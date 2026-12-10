import "server-only";
import JSZip from "jszip";
import { createAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKET } from "@/lib/storage-constants";

export type BackupResult = {
  blob: Blob;
  fileName: string;
  testCount: number;
  questionCount: number;
  mediaCount: number;
  skippedMedia: string[];
};

export type BackupOptions = {
  testIds?: string[];
  sections?: ("listening" | "reading")[];
};

const MAX_MEDIA_FILE_BYTES = 25 * 1024 * 1024;

function collectMediaPaths(value: unknown, out: Set<string>): void {
  if (typeof value === "string") {
    if (/^(audio|images|avatars|pdfs)\//.test(value)) out.add(value);
  } else if (Array.isArray(value)) {
    value.forEach((entry) => collectMediaPaths(entry, out));
  } else if (typeof value === "object" && value !== null) {
    Object.values(value).forEach((entry) => collectMediaPaths(entry, out));
  }
}

/**
 * Menyusun arsip ZIP berisi seluruh bank soal: data tes, soal, opsi, kunci,
 * dan konfigurasi interaktif dalam backup.json, beserta file media yang
 * dirujuk (folder media/). File media yang gagal diunduh atau melebihi
 * 25 MB dicatat di manifest.json, tidak menggagalkan seluruh backup.
 */
export async function buildQuestionBankBackup(
  options: BackupOptions = {},
): Promise<BackupResult> {
  const admin = createAdminClient();
  const zip = new JSZip();
  const mediaPaths = new Set<string>();

  let testsQuery = admin
    .from("tests")
    .select("*")
    .order("created_at", { ascending: true });
  if (options.testIds && options.testIds.length > 0) {
    testsQuery = testsQuery.in("id", options.testIds);
  }
  const testsResult = await testsQuery;
  if (testsResult.error) throw new Error(testsResult.error.message);

  const exportedTests = [];
  let questionCount = 0;

  for (const test of testsResult.data ?? []) {
    if (test.pdf_path) mediaPaths.add(test.pdf_path);
    if (test.student_pdf_path) mediaPaths.add(test.student_pdf_path);
    if (test.listening_audio_path) {
      mediaPaths.add(test.listening_audio_path);
    }

    let questionsQuery = admin
      .from("questions")
      .select(
        "*, question_options(*), answer_keys(correct_option_id), interactive_answer_keys(answer)",
      )
      .eq("test_id", test.id)
      .order("position", { ascending: true });
    if (options.sections && options.sections.length > 0) {
      questionsQuery = questionsQuery.in("section", options.sections);
    }
    const questionsResult = await questionsQuery;
    if (questionsResult.error) throw new Error(questionsResult.error.message);

    const questions = (questionsResult.data ?? []).map((question) => {
      questionCount += 1;
      if (question.audio_path) mediaPaths.add(question.audio_path);
      if (question.image_path) mediaPaths.add(question.image_path);
      for (const option of question.question_options ?? []) {
        if (option.image_path) mediaPaths.add(option.image_path);
      }
      return question;
    });

    const attemptRows =
      options.sections && options.sections.length > 0
        ? []
        : await (async () => {
            const attemptsResult = await admin
              .from("attempts")
              .select("*")
              .eq("test_id", test.id)
              .order("started_at", { ascending: true });
            if (attemptsResult.error)
              throw new Error(attemptsResult.error.message);
            return attemptsResult.data ?? [];
          })();
    const answersByAttempt = new Map<string, unknown[]>();
    if (attemptRows.length > 0) {
      const answersResult = await admin
        .from("attempt_answers")
        .select("*")
        .in(
          "attempt_id",
          attemptRows.map((attempt) => attempt.id),
        );
      if (answersResult.error) throw new Error(answersResult.error.message);
      for (const answer of answersResult.data ?? []) {
        const list = answersByAttempt.get(answer.attempt_id) ?? [];
        list.push(answer);
        answersByAttempt.set(answer.attempt_id, list);
      }
    }
    const attempts = attemptRows.map((attempt) => ({
      ...attempt,
      answers: answersByAttempt.get(attempt.id) ?? [],
    }));

    exportedTests.push({ ...test, questions, attempts });
  }

  const skippedMedia: string[] = [];
  let mediaCount = 0;
  for (const exportedTest of exportedTests) {
    collectMediaPaths(exportedTest, mediaPaths);
  }
  for (const path of mediaPaths) {
    const { data, error } = await admin.storage
      .from(STORAGE_BUCKET)
      .download(path);
    if (error || !data) {
      skippedMedia.push(path);
      continue;
    }
    if (data.size > MAX_MEDIA_FILE_BYTES) {
      skippedMedia.push(path);
      continue;
    }
    zip.file(`media/${path}`, data);
    mediaCount += 1;
  }

  const manifest = {
    exportedAt: new Date().toISOString(),
    version: 1,
    scope: {
      testIds: options.testIds ?? "all",
      sections: options.sections ?? "all",
    },
    testCount: exportedTests.length,
    questionCount,
    mediaCount,
    skippedMedia: [...skippedMedia].sort(),
  };

  zip.file(
    "backup.json",
    JSON.stringify({ manifest, tests: exportedTests }, null, 2),
  );
  zip.file("manifest.json", JSON.stringify(manifest, null, 2));

  const blob = await zip.generateAsync({ type: "blob" });
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;

  return {
    blob,
    fileName: `bright-mandarin-backup-${stamp}.zip`,
    testCount: exportedTests.length,
    questionCount,
    mediaCount,
    skippedMedia: manifest.skippedMedia,
  };
}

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
const DOWNLOAD_CONCURRENCY = 8;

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
 * Menyusun arsip ZIP berisi bank soal: data tes, soal, opsi, kunci, dan
 * konfigurasi interaktif dalam backup.json (termasuk arsip pengerjaan bila
 * tanpa filter bagian), beserta file media yang dirujuk (folder media/).
 * Semua query data dan unduhan media dijalankan paralel; media yang sudah
 * terkompresi (mp3/jpg/pdf) disimpan tanpa kompresi ulang (STORE).
 */
export async function buildQuestionBankBackup(
  options: BackupOptions = {},
): Promise<BackupResult> {
  const admin = createAdminClient();
  const zip = new JSZip();

  let testsQuery = admin
    .from("tests")
    .select("*")
    .order("created_at", { ascending: true });
  if (options.testIds && options.testIds.length > 0) {
    testsQuery = testsQuery.in("id", options.testIds);
  }
  const testsResult = await testsQuery;
  if (testsResult.error) throw new Error(testsResult.error.message);
  const tests = testsResult.data ?? [];
  const testIds = tests.map((test) => test.id);
  const hasSectionFilter =
    !!options.sections && options.sections.length > 0;

  const [questionsResult, attemptsResult] = await Promise.all([
    testIds.length > 0
      ? (() => {
          let query = admin
            .from("questions")
            .select(
              "*, question_options(*), answer_keys(correct_option_id), interactive_answer_keys(answer)",
            )
            .in("test_id", testIds)
            .order("test_id", { ascending: true })
            .order("position", { ascending: true });
          if (hasSectionFilter) {
            query = query.in("section", options.sections ?? []);
          }
          return query;
        })()
      : Promise.resolve({ data: [] as never[], error: null }),
    !hasSectionFilter && testIds.length > 0
      ? admin
          .from("attempts")
          .select("*")
          .in("test_id", testIds)
          .order("started_at", { ascending: true })
      : Promise.resolve({ data: [] as never[], error: null }),
  ]);
  if (questionsResult.error) throw new Error(questionsResult.error.message);
  if (attemptsResult.error) throw new Error(attemptsResult.error.message);

  const attemptRows = attemptsResult.data ?? [];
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

  const questionsByTest = new Map<
    string,
    NonNullable<typeof questionsResult.data>[number][]
  >();
  for (const question of questionsResult.data ?? []) {
    const list = questionsByTest.get(question.test_id) ?? [];
    list.push(question);
    questionsByTest.set(question.test_id, list);
  }
  const attemptsByTest = new Map<
    string,
    (typeof attemptRows)[number][]
  >();
  for (const attempt of attemptRows) {
    const list = attemptsByTest.get(attempt.test_id) ?? [];
    list.push(attempt);
    attemptsByTest.set(attempt.test_id, list);
  }

  let questionCount = 0;
  const exportedTests = tests.map((test) => {
    const questions = questionsByTest.get(test.id) ?? [];
    questionCount += questions.length;
    const attempts = (attemptsByTest.get(test.id) ?? []).map((attempt) => ({
      ...attempt,
      answers: answersByAttempt.get(attempt.id) ?? [],
    }));
    return { ...test, questions, attempts };
  });

  const mediaPathSet = new Set<string>();
  for (const exportedTest of exportedTests) {
    collectMediaPaths(exportedTest, mediaPathSet);
  }
  const mediaPaths = [...mediaPathSet];

  const skippedMedia: string[] = [];
  let mediaCount = 0;
  let cursor = 0;
  async function downloadWorker(): Promise<void> {
    while (cursor < mediaPaths.length) {
      const path = mediaPaths[cursor];
      cursor += 1;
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
      zip.file(`media/${path}`, data, { compression: "STORE" });
      mediaCount += 1;
    }
  }
  await Promise.all(
    Array.from(
      { length: Math.min(DOWNLOAD_CONCURRENCY, Math.max(mediaPaths.length, 1)) },
      () => downloadWorker(),
    ),
  );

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

  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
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

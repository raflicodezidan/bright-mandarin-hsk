import "server-only";
import JSZip from "jszip";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKET } from "@/lib/storage-constants";
import type { Json } from "@/lib/supabase/database.types";

export type RestoreResult = {
  testCount: number;
  questionCount: number;
  mediaCount: number;
  skippedMedia: string[];
};

type JsonRecord = Record<string, unknown>;

const UPLOAD_CONCURRENCY = 8;
const QUESTION_TYPES = new Set([
  "multiple_choice",
  "matching",
  "hanzi_blank",
  "rearrange_sentence",
  "writing",
]);

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : fallback;
}

function collectStrings(value: unknown, out: Set<string>): void {
  if (typeof value === "string") {
    out.add(value);
  } else if (Array.isArray(value)) {
    value.forEach((entry) => collectStrings(entry, out));
  } else if (isRecord(value)) {
    Object.values(value).forEach((entry) => collectStrings(entry, out));
  }
}

function replaceStrings(
  value: unknown,
  replacements: Map<string, string>,
): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      if (typeof entry === "string" && replacements.has(entry)) {
        value[index] = replacements.get(entry);
      } else {
        replaceStrings(entry, replacements);
      }
    });
  } else if (isRecord(value)) {
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === "string" && replacements.has(entry)) {
        value[key] = replacements.get(entry);
      } else {
        replaceStrings(entry, replacements);
      }
    }
  }
}

function contentTypeFor(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "svg":
      return "image/svg+xml";
    case "mp3":
      return "audio/mpeg";
    case "pdf":
      return "application/pdf";
    default:
      return "application/octet-stream";
  }
}

/**
 * Memulihkan bank soal dari arsip ZIP hasil buildQuestionBankBackup.
 * Tes hasil pulihan selalu dibuat sebagai draf dengan ID baru; file media
 * diunggah ulang (paralel) dengan path baru dan semua referensinya dipetakan
 * ulang. Soal/opsi/kunci dimasukkan sekaligus per batch. Riwayat pengerjaan
 * yang ikut terarsip di ZIP tidak dimasukkan kembali ke database.
 */
export async function restoreQuestionBankBackup(
  zipBuffer: ArrayBuffer,
  ownerId: string,
): Promise<RestoreResult> {
  const zip = await JSZip.loadAsync(zipBuffer);
  const backupFile = zip.file("backup.json");
  if (!backupFile) {
    throw new Error("File backup.json tidak ditemukan di arsip.");
  }

  const parsed: unknown = JSON.parse(await backupFile.async("string"));
  if (!isRecord(parsed) || !Array.isArray(parsed.tests)) {
    throw new Error("Format backup.json tidak valid.");
  }
  const exportedTests = parsed.tests.filter(isRecord);
  if (exportedTests.length === 0) {
    throw new Error("Tidak ada tes di dalam arsip backup.");
  }

  const admin = createAdminClient();

  const testIdMap = new Map<string, string>();
  for (const test of exportedTests) {
    const oldId = asString(test.id);
    if (oldId) testIdMap.set(oldId, randomUUID());
  }

  const zipMedia = new Map<string, JSZip.JSZipObject>();
  for (const [name, entry] of Object.entries(zip.files)) {
    if (!entry.dir && name.startsWith("media/")) {
      zipMedia.set(name.slice("media/".length), entry);
    }
  }

  const referenced = new Set<string>();
  collectStrings(exportedTests, referenced);
  const mediaLike = (path: string) =>
    /^(audio|images|avatars|pdfs)\//.test(path);
  const referencedMedia = [...referenced].filter(
    (path) => mediaLike(path) && zipMedia.has(path),
  );
  const skippedMedia = [...referenced]
    .filter((path) => mediaLike(path) && !zipMedia.has(path))
    .sort();

  function newStoragePath(oldPath: string): string {
    const ext = oldPath.split(".").pop()?.toLowerCase() ?? "bin";
    const pdfMatch = /^pdfs\/([0-9a-f-]{36})\//i.exec(oldPath);
    if (pdfMatch) {
      const mappedTestId = testIdMap.get(pdfMatch[1]) ?? randomUUID();
      return `pdfs/${mappedTestId}/${randomUUID()}.${ext}`;
    }
    const folder = oldPath.split("/")[0];
    return `${folder}/${randomUUID()}.${ext}`;
  }

  const pathMap = new Map<string, string>();
  let mediaCount = 0;
  let cursor = 0;
  async function uploadWorker(): Promise<void> {
    while (cursor < referencedMedia.length) {
      const oldPath = referencedMedia[cursor];
      cursor += 1;
      const entry = zipMedia.get(oldPath);
      if (!entry) continue;
      const newPath = newStoragePath(oldPath);
      const bytes = await entry.async("uint8array");
      const uploaded = await admin.storage
        .from(STORAGE_BUCKET)
        .upload(newPath, bytes, {
          contentType: contentTypeFor(oldPath),
          upsert: false,
        });
      if (uploaded.error) {
        throw new Error(
          `Gagal mengunggah media ${oldPath}: ${uploaded.error.message}`,
        );
      }
      pathMap.set(oldPath, newPath);
      mediaCount += 1;
    }
  }
  await Promise.all(
    Array.from(
      {
        length: Math.min(
          UPLOAD_CONCURRENCY,
          Math.max(referencedMedia.length, 1),
        ),
      },
      () => uploadWorker(),
    ),
  );

  replaceStrings(exportedTests, pathMap);

  const createdTestIds: string[] = [];
  let questionCount = 0;

  try {
    for (const test of exportedTests) {
      const oldTestId = asString(test.id) ?? "";
      const newTestId = testIdMap.get(oldTestId) ?? randomUUID();
      const check = await admin
        .from("tests")
        .insert({
          id: newTestId,
          title: asString(test.title) ?? "Tes hasil pulihkan",
          level: Math.min(Math.max(asNumber(test.level, 1), 1), 6),
          description: asString(test.description) ?? "",
          duration_minutes: Math.min(
            Math.max(asNumber(test.duration_minutes, 30), 1),
            1440,
          ),
          status: "draft",
          pdf_path: asString(test.pdf_path),
          student_pdf_path: asString(test.student_pdf_path),
          listening_audio_path: asString(test.listening_audio_path),
          created_by: ownerId,
        })
        .select("id")
        .single();
      if (check.error || !check.data) {
        throw new Error(
          `Gagal memulihkan tes "${asString(test.title) ?? oldTestId}": ${check.error?.message ?? "tidak diketahui"}`,
        );
      }
      createdTestIds.push(newTestId);

      const rawQuestions = Array.isArray(test.questions)
        ? test.questions.filter(isRecord)
        : [];

      type OptionPlan = {
        oldOptionId: string | null;
        newOptionId: string;
        row: {
          id: string;
          question_id: string;
          label: string;
          text: string;
          image_path: string | null;
        };
      };

      const questionRows: {
        id: string;
        test_id: string;
        section: "listening" | "reading";
        position: number;
        prompt: string;
        question_type:
          | "multiple_choice"
          | "matching"
          | "hanzi_blank"
          | "rearrange_sentence"
          | "writing";
        interaction_config: Json;
        image_path: string | null;
        audio_path: string | null;
        weight: number;
      }[] = [];
      const optionPlansByQuestion = new Map<string, OptionPlan[]>();

      rawQuestions.forEach((question, positionIndex) => {
        const newQuestionId = randomUUID();
        const rawType = asString(question.question_type);
        const questionType =
          rawType && QUESTION_TYPES.has(rawType)
            ? (rawType as (typeof questionRows)[number]["question_type"])
            : "multiple_choice";

        questionRows.push({
          id: newQuestionId,
          test_id: newTestId,
          section: question.section === "listening" ? "listening" : "reading",
          position: Math.max(
            1,
            asNumber(question.position, positionIndex + 1),
          ),
          prompt: asString(question.prompt) ?? "",
          question_type: questionType,
          interaction_config: (isRecord(question.interaction_config)
            ? question.interaction_config
            : {}) as Json,
          image_path: asString(question.image_path),
          audio_path: asString(question.audio_path),
          weight: Math.max(1, asNumber(question.weight, 1)),
        });

        const rawOptions = Array.isArray(question.question_options)
          ? question.question_options.filter(isRecord)
          : [];
        const plans: OptionPlan[] = rawOptions.map((option, index) => {
          const newOptionId = randomUUID();
          return {
            oldOptionId: asString(option.id),
            newOptionId,
            row: {
              id: newOptionId,
              question_id: newQuestionId,
              label:
                asString(option.label)?.slice(0, 1) ??
                String.fromCharCode(65 + index),
              text: asString(option.text) ?? "",
              image_path: asString(option.image_path),
            },
          };
        });
        optionPlansByQuestion.set(newQuestionId, plans);
      });

      if (questionRows.length > 0) {
        const inserted = await admin.from("questions").insert(questionRows);
        if (inserted.error) {
          throw new Error(
            `Gagal memulihkan soal: ${inserted.error.message}`,
          );
        }
        questionCount += questionRows.length;
      }

      const optionRows = [...optionPlansByQuestion.values()].flatMap(
        (plans) => plans.map((plan) => plan.row),
      );
      if (optionRows.length > 0) {
        const inserted = await admin
          .from("question_options")
          .insert(optionRows);
        if (inserted.error) {
          throw new Error(
            `Gagal memulihkan opsi soal: ${inserted.error.message}`,
          );
        }
      }

      const answerKeyRows: {
        question_id: string;
        correct_option_id: string;
      }[] = [];
      const interactiveKeyRows: { question_id: string; answer: Json }[] = [];
      rawQuestions.forEach((question, index) => {
        const newQuestionId = questionRows[index].id;
        const plans = optionPlansByQuestion.get(newQuestionId) ?? [];

        if (isRecord(question.answer_keys)) {
          const oldCorrectId = asString(
            question.answer_keys.correct_option_id,
          );
          const mapped = plans.find(
            (plan) => plan.oldOptionId === oldCorrectId,
          );
          if (oldCorrectId && mapped) {
            answerKeyRows.push({
              question_id: newQuestionId,
              correct_option_id: mapped.newOptionId,
            });
          }
        }

        if (
          isRecord(question.interactive_answer_keys) &&
          isRecord(question.interactive_answer_keys.answer)
        ) {
          interactiveKeyRows.push({
            question_id: newQuestionId,
            answer: question.interactive_answer_keys.answer as Json,
          });
        }
      });

      if (answerKeyRows.length > 0) {
        const inserted = await admin
          .from("answer_keys")
          .insert(answerKeyRows);
        if (inserted.error) {
          throw new Error(
            `Gagal memulihkan kunci jawaban: ${inserted.error.message}`,
          );
        }
      }
      if (interactiveKeyRows.length > 0) {
        const inserted = await admin
          .from("interactive_answer_keys")
          .insert(interactiveKeyRows);
        if (inserted.error) {
          throw new Error(
            `Gagal memulihkan kunci interaktif: ${inserted.error.message}`,
          );
        }
      }
    }
  } catch (error) {
    for (const createdId of createdTestIds) {
      await admin.from("tests").delete().eq("id", createdId);
    }
    throw error;
  }

  return {
    testCount: createdTestIds.length,
    questionCount,
    mediaCount,
    skippedMedia,
  };
}

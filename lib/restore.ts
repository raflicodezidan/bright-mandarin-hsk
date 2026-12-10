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
    for (const entry of value) collectStrings(entry, out);
  } else if (isRecord(value)) {
    for (const entry of Object.values(value)) collectStrings(entry, out);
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
 * diunggah ulang dengan path baru dan semua referensinya dipetakan ulang.
 * Riwayat pengerjaan tidak ikut terpulihkan karena memang tidak masuk backup.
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

  // Petakan ID tes lama ke baru lebih dulu agar path PDF bisa disesuaikan.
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

  const pathMap = new Map<string, string>();
  let mediaCount = 0;
  for (const oldPath of referencedMedia) {
    const entry = zipMedia.get(oldPath);
    if (!entry) continue;
    const ext = oldPath.split(".").pop()?.toLowerCase() ?? "bin";
    let newPath: string;
    const pdfMatch = /^pdfs\/([0-9a-f-]{36})\//i.exec(oldPath);
    if (pdfMatch) {
      const mappedTestId = testIdMap.get(pdfMatch[1]) ?? randomUUID();
      newPath = `pdfs/${mappedTestId}/${randomUUID()}.${ext}`;
    } else {
      const folder = oldPath.split("/")[0];
      newPath = `${folder}/${randomUUID()}.${ext}`;
    }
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
      let positionFallback = 0;
      for (const question of rawQuestions) {
        positionFallback += 1;
        const newQuestionId = randomUUID();
        const rawType = asString(question.question_type);
        const questionType =
          rawType === "matching" ||
          rawType === "hanzi_blank" ||
          rawType === "rearrange_sentence" ||
          rawType === "writing"
            ? rawType
            : "multiple_choice";

        const inserted = await admin
          .from("questions")
          .insert({
            id: newQuestionId,
            test_id: newTestId,
            section:
              question.section === "listening" ? "listening" : "reading",
            position: Math.max(1, asNumber(question.position, positionFallback)),
            prompt: asString(question.prompt) ?? "",
            question_type: questionType,
            interaction_config: (isRecord(question.interaction_config)
              ? question.interaction_config
              : {}) as Json,
            image_path: asString(question.image_path),
            audio_path: asString(question.audio_path),
            weight: Math.max(1, asNumber(question.weight, 1)),
          })
          .select("id")
          .single();
        if (inserted.error || !inserted.data) {
          throw new Error(
            `Gagal memulihkan soal: ${inserted.error?.message ?? "tidak diketahui"}`,
          );
        }
        questionCount += 1;

        const optionIdMap = new Map<string, string>();
        const rawOptions = Array.isArray(question.question_options)
          ? question.question_options.filter(isRecord)
          : [];
        for (let index = 0; index < rawOptions.length; index += 1) {
          const option = rawOptions[index];
          const newOptionId = randomUUID();
          const oldOptionId = asString(option.id);
          if (oldOptionId) optionIdMap.set(oldOptionId, newOptionId);
          const optInsert = await admin.from("question_options").insert({
            id: newOptionId,
            question_id: newQuestionId,
            label: asString(option.label)?.slice(0, 1) ?? String.fromCharCode(65 + index),
            text: asString(option.text) ?? "",
            image_path: asString(option.image_path),
          });
          if (optInsert.error) {
            throw new Error(
              `Gagal memulihkan opsi soal: ${optInsert.error.message}`,
            );
          }
        }

        if (isRecord(question.answer_keys)) {
          const oldCorrectId = asString(question.answer_keys.correct_option_id);
          const mappedCorrectId = oldCorrectId
            ? optionIdMap.get(oldCorrectId)
            : undefined;
          if (mappedCorrectId) {
            const keyInsert = await admin.from("answer_keys").insert({
              question_id: newQuestionId,
              correct_option_id: mappedCorrectId,
            });
            if (keyInsert.error) {
              throw new Error(
                `Gagal memulihkan kunci jawaban: ${keyInsert.error.message}`,
              );
            }
          }
        }

        if (
          isRecord(question.interactive_answer_keys) &&
          isRecord(question.interactive_answer_keys.answer)
        ) {
          const keyInsert = await admin
            .from("interactive_answer_keys")
            .insert({
              question_id: newQuestionId,
              answer: question.interactive_answer_keys.answer as Json,
            });
          if (keyInsert.error) {
            throw new Error(
              `Gagal memulihkan kunci interaktif: ${keyInsert.error.message}`,
            );
          }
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

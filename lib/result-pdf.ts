import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  PDFDocument,
  rgb,
  type PDFPage,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/format";

export type ResultPdf = {
  bytes: Uint8Array;
  fileName: string;
  studentName: string;
  studentUsername: string;
  testTitle: string;
  testLevel: number;
  percentage: number | null;
  statusLabel: string;
};

type QuestionType =
  | "multiple_choice"
  | "matching"
  | "hanzi_blank"
  | "rearrange_sentence"
  | "writing";

type QuestionRow = {
  id: string;
  section: "listening" | "reading";
  position: number;
  prompt: string;
  question_type: QuestionType | null;
  interaction_config: {
    choices?: { label: string; text: string }[];
    leftItems?: { id: string; text: string; imagePath?: string | null }[];
    rightItems?: { id: string; text: string; imagePath?: string | null }[];
    tokens?: { id: string; text: string }[];
  } | null;
  question_options: { id: string; label: string; text: string | null }[] | null;
  answer_keys: { correct_option_id: string | null } | null;
  interactive_answer_keys: { answer: Record<string, unknown> | null } | null;
};

type AnswerRow = {
  question_id: string;
  selected_option_id: string | null;
  answer_payload: Record<string, unknown> | null;
  manual_points: number | null;
};

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 44;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_SPACE = 28;

const COLORS = {
  text: rgb(0.09, 0.09, 0.11),
  muted: rgb(0.45, 0.45, 0.51),
  line: rgb(0.86, 0.85, 0.82),
  success: rgb(0.11, 0.37, 0.23),
  danger: rgb(0.65, 0.15, 0.15),
  primary: rgb(0.09, 0.09, 0.11),
};

const SECTION_LABEL: Record<"listening" | "reading", string> = {
  listening: "Listening",
  reading: "Reading",
};

const STATUS_LABEL: Record<string, string> = {
  submitted: "Selesai",
  expired: "Waktu habis",
  in_progress: "Sedang berlangsung",
};

function sanitize(value: string): string {
  return value
    .replace(/([^\s|]+)\|[^|\n]+\|/g, "$1")
    .replace(/[\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ");
}

function textOrDash(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();
  return trimmed.length > 0 ? trimmed : "-";
}

function matchesPayload(left: unknown, right: unknown): boolean {
  if (
    typeof left !== "object" ||
    left === null ||
    typeof right !== "object" ||
    right === null
  ) {
    return false;
  }
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  const keys = Object.keys(b);
  return (
    keys.length > 0 &&
    keys.length === Object.keys(a).length &&
    keys.every((item) => a[item] === b[item])
  );
}

type AnswerTexts = { student: string; correct: string; correctFlag: boolean };

function describeAnswer(question: QuestionRow, answer?: AnswerRow): AnswerTexts {
  const config = question.interaction_config ?? {};
  const options = question.question_options ?? [];
  const key = question.interactive_answer_keys?.answer ?? null;
  const payload = answer?.answer_payload ?? null;
  const type = question.question_type ?? "multiple_choice";

  const choiceText = (label: unknown): string => {
    const found = config.choices?.find((choice) => choice.label === label);
    return found ? found.text : "";
  };
  const leftText = (id: unknown): string => {
    const item = config.leftItems?.find((entry) => entry.id === id);
    return item?.text || (item?.imagePath ? "Gambar" : String(id ?? ""));
  };
  const rightText = (id: unknown): string => {
    const item = config.rightItems?.find((entry) => entry.id === id);
    return item?.text || (item?.imagePath ? "Gambar" : String(id ?? ""));
  };
  const tokenText = (id: unknown): string =>
    config.tokens?.find((token) => token.id === id)?.text ?? String(id ?? "");

  if (type === "matching") {
    const studentMatches = (payload?.matches ?? {}) as Record<string, string>;
    const keyMatches = (key?.matches ?? {}) as Record<string, string>;
    const render = (matches: Record<string, string>) =>
      Object.entries(matches)
        .map(([leftId, rightId]) => `${leftText(leftId)} → ${rightText(rightId)}`)
        .join("; ");
    return {
      student: render(studentMatches) || "Tidak dijawab",
      correct: render(keyMatches) || "-",
      correctFlag: matchesPayload(payload?.matches, key?.matches),
    };
  }

  if (type === "hanzi_blank") {
    const studentLabel = payload?.selectedLabel;
    const keyLabel = key?.correctLabel;
    const render = (label: unknown) =>
      label
        ? `${String(label).toUpperCase()}. ${choiceText(label)}`
        : "Tidak dijawab";
    return {
      student: render(studentLabel),
      correct: keyLabel ? render(keyLabel) : "-",
      correctFlag:
        typeof studentLabel === "string" &&
        typeof keyLabel === "string" &&
        studentLabel === keyLabel,
    };
  }

  if (type === "rearrange_sentence") {
    const studentOrder = (payload?.order as string[] | undefined) ?? [];
    const keyOrder = (key?.order as string[] | undefined) ?? [];
    return {
      student:
        studentOrder.length > 0
          ? studentOrder.map((id) => tokenText(id)).join(" ")
          : "Tidak dijawab",
      correct:
        keyOrder.length > 0
          ? keyOrder.map((id) => tokenText(id)).join(" ")
          : "-",
      correctFlag:
        studentOrder.length > 0 &&
        JSON.stringify(studentOrder) === JSON.stringify(keyOrder),
    };
  }

  if (type === "writing") {
    const text = typeof payload?.text === "string" ? payload.text : "";
    return {
      student: text.trim() ? text : "Tidak dijawab",
      correct:
        answer?.manual_points != null
          ? `${answer.manual_points} poin (koreksi manual)`
          : "Belum dinilai",
      correctFlag: (answer?.manual_points ?? 0) > 0,
    };
  }

  const selected = options.find(
    (option) => option.id === answer?.selected_option_id,
  );
  const correct = options.find(
    (option) => option.id === question.answer_keys?.correct_option_id,
  );
  return {
    student: selected
      ? `${selected.label}. ${textOrDash(selected.text)}`
      : "Tidak dijawab",
    correct: correct ? `${correct.label}. ${textOrDash(correct.text)}` : "-",
    correctFlag: Boolean(
      selected &&
        question.answer_keys?.correct_option_id &&
        selected.id === question.answer_keys.correct_option_id,
    ),
  };
}

function formatPercentage(correct: number | null, total: number | null): number | null {
  if (correct === null || total === null || total === 0) return null;
  return Math.round((correct / total) * 100);
}

export async function generateResultPdf(
  attemptId: string,
): Promise<{ ok: true; data: ResultPdf } | { ok: false; error: string }> {
  const admin = createAdminClient();

  const attempt = await admin
    .from("attempts")
    .select("*")
    .eq("id", attemptId)
    .maybeSingle();

  if (!attempt.data) {
    return { ok: false, error: "Pengerjaan tidak ditemukan." };
  }
  if (attempt.data.status === "in_progress") {
    return { ok: false, error: "Pengerjaan belum selesai." };
  }

  const [test, student, assignment] = await Promise.all([
    admin
      .from("tests")
      .select("id, title, level, duration_minutes")
      .eq("id", attempt.data.test_id)
      .maybeSingle(),
    admin
      .from("profiles")
      .select("full_name, username")
      .eq("id", attempt.data.student_id)
      .maybeSingle(),
    admin
      .from("teacher_students")
      .select("teacher_id")
      .eq("student_id", attempt.data.student_id)
      .is("ended_at", null)
      .limit(1)
      .maybeSingle(),
  ]);

  if (!test.data || !student.data) {
    return { ok: false, error: "Data tes atau murid tidak ditemukan." };
  }

  const teacher = assignment.data?.teacher_id
    ? await admin
        .from("profiles")
        .select("full_name")
        .eq("id", assignment.data.teacher_id)
        .maybeSingle()
    : null;

  const [questionsResult, answersResult] = await Promise.all([
    admin
      .from("questions")
      .select(
        "id, section, position, prompt, question_type, interaction_config, question_options(id, label, text), answer_keys(correct_option_id), interactive_answer_keys(answer)",
      )
      .eq("test_id", attempt.data.test_id)
      .order("position", { ascending: true }),
    admin
      .from("attempt_answers")
      .select("question_id, selected_option_id, answer_payload, manual_points")
      .eq("attempt_id", attemptId),
  ]);

  const answers = new Map(
    ((answersResult.data ?? []) as AnswerRow[]).map((answer) => [
      answer.question_id,
      {
        ...answer,
        answer_payload:
          answer.answer_payload && typeof answer.answer_payload === "object"
            ? (answer.answer_payload as Record<string, unknown>)
            : null,
      },
    ]),
  );

  const sectionOrder = { listening: 0, reading: 1 } as const;
  const questions = ([...(questionsResult.data ?? [])] as unknown as QuestionRow[]).sort(
    (a, b) => {
      if (a.section !== b.section) {
        return sectionOrder[a.section] - sectionOrder[b.section];
      }
      return a.position - b.position;
    },
  );

  const fontBytes = await readFile(
    path.join(process.cwd(), "assets", "fonts", "NotoSansSC-Regular.otf"),
  );

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontBytes, { subset: true });

  const studentName = student.data.full_name;
  const studentUsername = student.data.username;
  const testTitle = test.data.title;
  const testLevel = test.data.level;
  const percent = formatPercentage(
    attempt.data.correct_count,
    attempt.data.total_count,
  );
  const statusLabel =
    STATUS_LABEL[attempt.data.status] ?? attempt.data.status;

  let page: PDFPage = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  function addPage() {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - MARGIN;
  }

  function ensureSpace(height: number) {
    if (y - height < MARGIN + FOOTER_SPACE) {
      addPage();
    }
  }

  function wrap(text: string, size: number, maxWidth: number): string[] {
    const clean = sanitize(text);
    const lines: string[] = [];
    for (const paragraph of clean.split(/\r?\n/)) {
      if (paragraph.length === 0) {
        lines.push("");
        continue;
      }
      let current = "";
      for (const char of paragraph) {
        const candidate = current + char;
        if (current.length > 0 && font.widthOfTextAtSize(candidate, size) > maxWidth) {
          lines.push(current);
          current = char;
        } else {
          current = candidate;
        }
      }
      lines.push(current);
    }
    return lines.length > 0 ? lines : [""];
  }

  function drawLines(
    text: string,
    options: {
      size: number;
      color: typeof COLORS.text;
      lineHeight: number;
      maxWidth?: number;
      gapBefore?: number;
      gapAfter?: number;
    },
  ) {
    const maxWidth = options.maxWidth ?? CONTENT_WIDTH;
    const lines = wrap(text, options.size, maxWidth);
    if (options.gapBefore) y -= options.gapBefore;
    for (const line of lines) {
      ensureSpace(options.lineHeight);
      page.drawText(line, {
        x: MARGIN,
        y: y - options.size,
        size: options.size,
        font,
        color: options.color,
      });
      y -= options.lineHeight;
    }
    if (options.gapAfter) y -= options.gapAfter;
  }

  function drawDivider(gapBefore = 8, gapAfter = 8) {
    ensureSpace(gapBefore + gapAfter + 1);
    y -= gapBefore;
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PAGE_WIDTH - MARGIN, y },
      thickness: 0.6,
      color: COLORS.line,
    });
    y -= gapAfter;
  }

  // Header laporan
  drawLines("Laporan Hasil Tes HSK", {
    size: 18,
    color: COLORS.primary,
    lineHeight: 24,
  });
  drawLines(`Dibuat ${formatDateTime(new Date())}`, {
    size: 9,
    color: COLORS.muted,
    lineHeight: 14,
    gapAfter: 8,
  });
  drawDivider(0, 12);

  // Ringkasan
  drawLines("Ringkasan", {
    size: 12,
    color: COLORS.primary,
    lineHeight: 18,
    gapAfter: 4,
  });

  const summaryRows: [string, string][] = [
    ["Murid", `${studentName} (@${studentUsername})`],
    ["Tes", `${testTitle} · HSK ${testLevel}`],
    ["Guru", teacher?.data?.full_name ?? "Belum ditugaskan"],
    [
      "Waktu",
      `${formatDateTime(attempt.data.started_at)} — ${
        attempt.data.submitted_at
          ? formatDateTime(attempt.data.submitted_at)
          : "-"
      }`,
    ],
    ["Status", statusLabel],
    [
      "Poin",
      `${attempt.data.correct_count ?? 0} / ${attempt.data.total_count ?? 0} (${percent === null ? "-" : `${percent}%`})`,
    ],
    [
      "Listening",
      `${attempt.data.listening_correct ?? 0} / ${attempt.data.listening_total ?? 0}`,
    ],
    [
      "Reading",
      `${attempt.data.reading_correct ?? 0} / ${attempt.data.reading_total ?? 0}`,
    ],
  ];

  for (const [label, value] of summaryRows) {
    drawLines(`${label}: ${value}`, {
      size: 10,
      color: COLORS.text,
      lineHeight: 15,
    });
  }

  drawDivider(10, 12);

  // Rincian jawaban
  drawLines("Rincian Jawaban", {
    size: 12,
    color: COLORS.primary,
    lineHeight: 18,
    gapAfter: 6,
  });

  if (questions.length === 0) {
    drawLines("Belum ada soal pada tes ini.", {
      size: 10,
      color: COLORS.muted,
      lineHeight: 15,
    });
  }

  questions.forEach((question, index) => {
    const answer = answers.get(question.id);
    const texts = describeAnswer(question, answer);
    const isInteractive = (question.question_type ?? "multiple_choice") !== "multiple_choice";
    const hasAnswer = isInteractive
      ? Boolean(answer?.answer_payload && Object.keys(answer.answer_payload).length > 0)
      : Boolean(answer?.selected_option_id);

    const unratedWriting =
      question.question_type === "writing" &&
      answer?.manual_points == null;
    const resultLabel = unratedWriting
      ? "Belum dinilai"
      : !hasAnswer
        ? "Tidak dijawab"
        : texts.correctFlag
          ? "Benar"
          : "Salah";
    const resultColor =
      unratedWriting || !hasAnswer
        ? COLORS.muted
        : texts.correctFlag
          ? COLORS.success
          : COLORS.danger;

    ensureSpace(80);

    // Baris judul soal
    page.drawText(`No. ${index + 1} · ${SECTION_LABEL[question.section]}`, {
      x: MARGIN,
      y: y - 11,
      size: 11,
      font,
      color: COLORS.primary,
    });
    const labelWidth = font.widthOfTextAtSize(`No. ${index + 1} · ${SECTION_LABEL[question.section]}`, 11);
    page.drawText(` · ${resultLabel}`, {
      x: MARGIN + labelWidth,
      y: y - 11,
      size: 10,
      font,
      color: resultColor,
    });
    y -= 18;

    drawLines(`Soal: ${textOrDash(question.prompt)}`, {
      size: 10,
      color: COLORS.text,
      lineHeight: 15,
    });
    drawLines(`Jawaban murid: ${texts.student}`, {
      size: 10,
      color: COLORS.text,
      lineHeight: 15,
    });
    drawLines(`Kunci: ${texts.correct}`, {
      size: 10,
      color: COLORS.muted,
      lineHeight: 15,
      gapAfter: 6,
    });

    if (index < questions.length - 1) {
      drawDivider(0, 8);
    }
  });

  // Nomor halaman
  const pages = pdf.getPages();
  const total = pages.length;
  for (let index = 0; index < total; index += 1) {
    const current = pages[index];
    const label = `Halaman ${index + 1} dari ${total}`;
    const width = font.widthOfTextAtSize(label, 8);
    current.drawText(label, {
      x: PAGE_WIDTH - MARGIN - width,
      y: MARGIN / 2,
      size: 8,
      font,
      color: COLORS.muted,
    });
  }

  const bytes = await pdf.save();

  const safeUsername = studentUsername.replace(/[^a-z0-9_-]/gi, "") || "murid";
  return {
    ok: true,
    data: {
      bytes,
      fileName: `hasil-tes-${safeUsername}-${attemptId.slice(0, 8)}.pdf`,
      studentName,
      studentUsername,
      testTitle,
      testLevel,
      percentage: percent,
      statusLabel,
    },
  };
}

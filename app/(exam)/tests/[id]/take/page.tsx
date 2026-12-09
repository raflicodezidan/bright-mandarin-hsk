import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStudent } from "@/lib/auth";
import { processResultEmails } from "@/lib/result-email";
import { TakeClient } from "./take-client";
import type { Database, Json } from "@/lib/supabase/database.types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mengerjakan tes" };

const SECTION_ORDER = { listening: 0, reading: 1 } as const;

const OVERLAY_KINDS = ["choice", "blank", "match", "drop"] as const;
type OverlayKind = (typeof OVERLAY_KINDS)[number];

function isOverlayKind(value: string | undefined): value is OverlayKind {
  return value !== undefined && (OVERLAY_KINDS as readonly string[]).includes(value);
}

const paperOptionSchema = z.object({
  id: z.string().uuid(),
  label: z.string().min(1).max(1),
  text: z.string().nullable(),
  image_path: z.string().nullable(),
});
const paperOptionsSchema = z.array(paperOptionSchema);

type GeneratedPaperRow =
  Database["public"]["Functions"]["get_attempt_paper"]["Returns"][number];

// Kolom dari LEFT JOIN bisa null walau generator menandainya non-null.
type PaperRow = Omit<
  GeneratedPaperRow,
  | "student_pdf_path"
  | "question_id"
  | "section"
  | "question_position"
  | "prompt"
  | "image_path"
  | "audio_path"
  | "question_type"
  | "interaction_config"
  | "selected_option_id"
  | "answer_payload"
> & {
  student_pdf_path: string | null;
  question_id: string | null;
  section: "listening" | "reading" | null;
  question_position: number | null;
  prompt: string | null;
  image_path: string | null;
  audio_path: string | null;
  question_type: Database["public"]["Enums"]["question_type"] | null;
  interaction_config: Json | null;
  selected_option_id: string | null;
  answer_payload: Json | null;
};

type QuestionRow = PaperRow & {
  question_id: string;
  section: "listening" | "reading";
  question_position: number;
  prompt: string;
  question_type: Database["public"]["Enums"]["question_type"];
};

function isQuestionRow(row: PaperRow): row is QuestionRow {
  return (
    row.question_id !== null &&
    row.section !== null &&
    row.question_position !== null &&
    row.prompt !== null &&
    row.question_type !== null
  );
}

export default async function TakePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const profile = await requireStudent();
  const { id } = await params;

  if (!z.string().uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_attempt_paper", {
    p_test_id: id,
  });

  const rows = (data ?? []) as PaperRow[];
  const paper = rows[0];
  if (error || !paper) redirect(`/tests/${id}/done`);

  const serverNow = new Date(paper.server_now);

  if (paper.attempt_status !== "in_progress") {
    redirect(`/tests/${id}/done`);
  }

  if (new Date(paper.attempt_expires_at).getTime() <= serverNow.getTime()) {
    await supabase.rpc("submit_attempt", { p_attempt_id: paper.attempt_id });
    after(() => processResultEmails(paper.attempt_id));
    redirect(`/tests/${id}/done`);
  }

  const questionRows = rows.filter(isQuestionRow);

  const ordered = [...questionRows].sort((a, b) => {
    if (a.section !== b.section) {
      return SECTION_ORDER[a.section] - SECTION_ORDER[b.section];
    }
    return a.question_position - b.question_position;
  });

  const questions = ordered.map((question, index) => {
    const config = (question.interaction_config ?? {}) as {
      overlays?: {
        id?: string;
        kind?: string;
        pageNumber?: number;
        label?: string;
        x?: number;
        y?: number;
        width?: number;
        height?: number;
      }[];
    };
    const defaultKind =
      question.question_type === "multiple_choice"
        ? "choice"
        : question.question_type === "matching"
          ? "match"
          : question.question_type === "rearrange_sentence"
            ? "drop"
            : "blank";
    const overlays = (config.overlays ?? [])
      .filter(
        (overlay) =>
          typeof overlay.pageNumber === "number" &&
          typeof overlay.x === "number" &&
          typeof overlay.y === "number",
      )
      .map((overlay, overlayIndex) => ({
        id: overlay.id ?? overlay.label ?? `overlay-${overlayIndex}`,
        kind: isOverlayKind(overlay.kind) ? overlay.kind : defaultKind,
        pageNumber: Number(overlay.pageNumber),
        label: overlay.label,
        x: Number(overlay.x),
        y: Number(overlay.y),
        width: Number(overlay.width ?? 0.045),
        height: Number(overlay.height ?? 0.065),
      }));

    const parsedOptions = paperOptionsSchema.safeParse(question.options);
    if (!parsedOptions.success) {
      throw new Error("Format opsi soal tidak valid.");
    }

    return {
      id: question.question_id,
      number: index + 1,
      section: question.section,
      prompt: question.prompt,
      imagePath: question.image_path,
      audioPath: question.audio_path,
      pdfPath: overlays.length > 0 ? paper.student_pdf_path : null,
      pdfOverlays: overlays,
      questionType: question.question_type,
      interactionConfig: (question.interaction_config ?? {}) as Json,
      options: parsedOptions.data
        .map((option) => ({
          id: option.id,
          label: option.label,
          text: option.text ?? "",
          imagePath: option.image_path,
          imageUrl: option.image_path
            ? `/api/media?path=${encodeURIComponent(option.image_path)}`
            : null,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    };
  });

  const initialAnswers: Record<string, string> = {};
  const initialInteractiveAnswers: Record<string, Record<string, unknown>> = {};
  for (const answer of questionRows) {
    if (answer.selected_option_id) {
      initialAnswers[answer.question_id] = answer.selected_option_id;
    }
    const payload = answer.answer_payload;
    if (
      payload &&
      typeof payload === "object" &&
      !Array.isArray(payload) &&
      Object.keys(payload).length > 0
    ) {
      initialInteractiveAnswers[answer.question_id] = payload as Record<
        string,
        unknown
      >;
    }
  }

  return (
    <TakeClient
      attemptId={paper.attempt_id}
      testId={id}
      testTitle={paper.test_title}
      expiresAt={paper.attempt_expires_at}
      serverNow={serverNow.toISOString()}
      questions={questions}
      initialAnswers={initialAnswers}
      initialInteractiveAnswers={initialInteractiveAnswers}
      studentName={profile.full_name}
    />
  );
}

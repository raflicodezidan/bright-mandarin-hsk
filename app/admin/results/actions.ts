"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { getSessionProfile, isStaffRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { databaseErrorMessage } from "@/lib/errors";
import { processResultEmails } from "@/lib/result-email";

const attemptIdSchema = z.string().uuid();

export type ResetResult =
  | { ok: true }
  | { ok: false; error: string };

export async function resetAttemptAction(
  attemptId: string,
): Promise<ResetResult> {
  const session = await getSessionProfile();
  if (!session || !isStaffRole(session.profile.role)) {
    return { ok: false, error: "Akses ditolak." };
  }

  if (!attemptIdSchema.safeParse(attemptId).success) {
    return { ok: false, error: "Pengerjaan tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("reset_attempt", {
    p_attempt_id: attemptId,
  });

  if (error) {
    return {
      ok: false,
      error: databaseErrorMessage(error, "Gagal mereset pengerjaan."),
    };
  }

  revalidatePath("/admin");
  revalidatePath("/admin/results");
  revalidatePath(`/admin/results/${attemptId}`);
  return { ok: true };
}

const manualScoreSchema = z.object({
  attemptId: z.string().uuid(),
  questionId: z.string().uuid(),
  points: z.number().int("Poin harus bilangan bulat.").min(0, "Poin tidak boleh negatif.").max(100, "Poin melebihi bobot soal."),
});

/** Koreksi manual: tetapkan poin jawaban (0..bobot soal), skor dihitung ulang di database. */
export async function setManualScoreAction(
  attemptId: string,
  questionId: string,
  points: number,
): Promise<ResetResult> {
  const session = await getSessionProfile();
  if (!session || !isStaffRole(session.profile.role)) {
    return { ok: false, error: "Akses ditolak." };
  }

  const parsed = manualScoreSchema.safeParse({ attemptId, questionId, points });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Input tidak valid." };
  }

  const supabase = await createClient();
  const gradedAttemptId = parsed.data.attemptId;

  async function essayCompletion() {
    const { data: att } = await supabase
      .from("attempts")
      .select("test_id")
      .eq("id", gradedAttemptId)
      .maybeSingle();
    if (!att) return { hasWriting: false, allGraded: false };

    const { data: qs } = await supabase
      .from("questions")
      .select("id")
      .eq("test_id", att.test_id)
      .eq("question_type", "writing");
    const ids = (qs ?? []).map((q) => q.id);
    if (ids.length === 0) return { hasWriting: false, allGraded: true };

    const { data: ans } = await supabase
      .from("attempt_answers")
      .select("question_id, manual_points")
      .eq("attempt_id", gradedAttemptId)
      .in("question_id", ids);
    const graded = new Set(
      (ans ?? [])
        .filter((a) => a.manual_points !== null)
        .map((a) => a.question_id),
    );
    return {
      hasWriting: true,
      allGraded: ids.every((id) => graded.has(id)),
    };
  }

  const beforeCompletion = await essayCompletion();

  const { error } = await supabase.rpc("set_manual_answer_score", {
    p_attempt_id: parsed.data.attemptId,
    p_question_id: parsed.data.questionId,
    p_points: parsed.data.points,
  });

  if (error) {
    return {
      ok: false,
      error: databaseErrorMessage(error, "Gagal menyimpan poin manual."),
    };
  }

  // Transisi terakhir menuju semua karangan dinilai: kirim laporan final
  // (putaran 2) berisi skor akhir. Email awal tetap dikirim saat submit.
  if (beforeCompletion.hasWriting && !beforeCompletion.allGraded) {
    const afterCompletion = await essayCompletion();
    if (afterCompletion.allGraded) {
      after(() => processResultEmails(parsed.data.attemptId, 2));
    }
  }

  revalidatePath("/admin/monitoring");
  revalidatePath("/admin/results");
  revalidatePath(`/admin/results/${attemptId}`);
  return { ok: true };
}

const updateTeacherNotesSchema = z.object({
  attemptId: z.string().uuid(),
  notes: z.string().max(2000, "Catatan maksimal 2000 karakter."),
});

export type UpdateTeacherNotesResult =
  | { ok: true }
  | { ok: false; error: string };

export async function updateTeacherNotesAction(
  attemptId: string,
  notes: string,
): Promise<UpdateTeacherNotesResult> {
  const session = await getSessionProfile();
  if (!session || !isStaffRole(session.profile.role)) {
    return { ok: false, error: "Akses ditolak." };
  }

  const parsed = updateTeacherNotesSchema.safeParse({ attemptId, notes });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Input tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_attempt_teacher_notes", {
    p_attempt_id: parsed.data.attemptId,
    p_notes: parsed.data.notes.trim(),
  });

  if (error) {
    return {
      ok: false,
      error: databaseErrorMessage(error, "Gagal menyimpan catatan evaluasi guru."),
    };
  }

  revalidatePath("/admin/monitoring");
  revalidatePath("/admin/results");
  revalidatePath(`/admin/results/${attemptId}`);
  return { ok: true };
}

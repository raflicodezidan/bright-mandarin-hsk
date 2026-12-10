import "server-only";
import nodemailer from "nodemailer";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateResultPdf, type ResultPdf } from "@/lib/result-pdf";

const MAX_ATTEMPTS = 5;
const STALE_SEND_MINUTES = 10;
const RETRY_BATCH_ATTEMPTS = 10;

type RecipientRole = "owner" | "admin" | "teacher";

type Recipient = {
  role: RecipientRole;
  email: string;
  name: string;
};

type OutboxRow = {
  id: string;
  recipient_email: string;
  recipient_name: string;
  recipient_role: string;
  round: number;
  attempts: number;
};

function normalizeEmail(value: string | null | undefined): string | null {
  const email = value?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function truncate(value: string, max = 500): string {
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

function createTransport() {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.trim();

  if (!user || !pass) return null;

  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

/**
 * Mengumpulkan penerima laporan: seluruh owner dan admin aktif, ditambah guru
 * yang saat ini membina murid tersebut.
 */
async function collectRecipients(studentId: string): Promise<Recipient[]> {
  const admin = createAdminClient();
  const recipients = new Map<string, Recipient>();

  const staff = await admin
    .from("profiles")
    .select("id, full_name, role, email")
    .in("role", ["owner", "admin"])
    .eq("is_active", true);

  const ownerFallback = normalizeEmail(process.env.OWNER_EMAIL);

  for (const row of staff.data ?? []) {
    const role = row.role as RecipientRole;
    const email =
      normalizeEmail(row.email) ?? (role === "owner" ? ownerFallback : null);
    if (!email || recipients.has(email)) continue;
    recipients.set(email, {
      role,
      email,
      name: row.full_name || (role === "owner" ? "Owner" : "Admin"),
    });
  }

  const assignment = await admin
    .from("teacher_students")
    .select("teacher_id")
    .eq("student_id", studentId)
    .is("ended_at", null)
    .order("assigned_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (assignment.data?.teacher_id) {
    const teacher = await admin
      .from("profiles")
      .select("full_name, email, is_active")
      .eq("id", assignment.data.teacher_id)
      .maybeSingle();

    const email = normalizeEmail(teacher.data?.email);
    if (email && teacher.data?.is_active !== false && !recipients.has(email)) {
      recipients.set(email, {
        role: "teacher",
        email,
        name: teacher.data?.full_name || "Guru",
      });
    }
  }

  return [...recipients.values()];
}

/**
 * Memasukkan penerima ke outbox. `on conflict do nothing` membuat pemanggilan
 * berulang (halaman selesai, retry cron) tidak menggandakan email.
 */
export async function queueResultEmails(
  attemptId: string,
  round = 1,
): Promise<{ queued: number }> {
  const admin = createAdminClient();

  const attempt = await admin
    .from("attempts")
    .select("student_id")
    .eq("id", attemptId)
    .maybeSingle();

  if (!attempt.data) return { queued: 0 };

  const recipients = await collectRecipients(attempt.data.student_id);
  if (recipients.length === 0) return { queued: 0 };

  const rows = recipients.map((recipient) => ({
    attempt_id: attemptId,
    recipient_role: recipient.role,
    recipient_email: recipient.email,
    recipient_name: recipient.name,
    round,
  }));

  const { error } = await admin
    .from("result_email_outbox")
    .upsert(rows, {
      onConflict: "attempt_id,recipient_email,round",
      ignoreDuplicates: true,
    });

  if (error) {
    console.error("[result-email] gagal mengisi outbox", error);
    return { queued: 0 };
  }

  return { queued: recipients.length };
}

async function markSent(
  outboxId: string,
  previousAttempts: number,
): Promise<void> {
  const admin = createAdminClient();
  await admin
    .from("result_email_outbox")
    .update({
      status: "sent",
      sent_at: new Date().toISOString(),
      attempts: previousAttempts + 1,
      last_error: null,
    })
    .eq("id", outboxId);
}

async function markFailed(
  outboxId: string,
  previousAttempts: number,
  message: string,
): Promise<void> {
  const admin = createAdminClient();
  await admin
    .from("result_email_outbox")
    .update({
      status: "failed",
      attempts: previousAttempts + 1,
      last_error: truncate(message),
    })
    .eq("id", outboxId);
}

function emailContent(pdf: ResultPdf, round = 1): { subject: string; text: string; html: string } {
  const isFinal = round > 1;
  const subject = `${isFinal ? "Hasil final tes" : "Hasil tes"} ${pdf.testTitle} - ${pdf.studentName}`;
  const score =
    pdf.percentage === null ? "-" : `${pdf.percentage}%`;
  const note = isFinal
    ? "Ini laporan final setelah koreksi manual selesai. PDF terlampir berisi ringkasan, rincian jawaban murid, dan kunci jawaban."
    : "PDF terlampir berisi ringkasan, rincian jawaban murid, dan kunci jawaban. Soal karangan yang belum dinilai ditandai \"Belum dinilai\" dan akan dikirim laporan final setelah dikoreksi manual.";

  const text = [
    "Laporan Hasil Tes HSK",
    "",
    `Murid: ${pdf.studentName} (@${pdf.studentUsername})`,
    `Tes: ${pdf.testTitle} · HSK ${pdf.testLevel}`,
    `Status: ${pdf.statusLabel}`,
    `Nilai: ${score}`,
    "",
    note,
  ].join("\n");

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#18181b;line-height:1.6">
      <h2 style="margin:0 0 12px;font-size:18px">Laporan Hasil Tes HSK</h2>
      <p style="margin:0 0 8px">Murid: <strong>${escapeHtml(pdf.studentName)}</strong> (@${escapeHtml(pdf.studentUsername)})</p>
      <p style="margin:0 0 8px">Tes: <strong>${escapeHtml(pdf.testTitle)}</strong> · HSK ${pdf.testLevel}</p>
      <p style="margin:0 0 8px">Status: ${escapeHtml(pdf.statusLabel)}</p>
      <p style="margin:0 0 16px">Nilai: <strong>${score}</strong></p>
      <p style="margin:0;color:#52525b">${escapeHtml(note)}</p>
    </div>
  `.trim();

  return { subject, text, html };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Mengirim email pending untuk satu attempt. Baris di-claim lebih dulu dengan
 * status `sending` agar dua pemanggilan bersamaan tidak mengirim dua kali.
 * PDF dibuat sekali lalu dilampirkan ke semua penerima.
 */
export async function sendPendingResultEmails(attemptId: string, round?: number): Promise<{
  sent: number;
  failed: number;
}> {
  const admin = createAdminClient();

  const transport = createTransport();
  if (!transport) {
    console.warn(
      "[result-email] GMAIL_USER/GMAIL_APP_PASSWORD belum diisi; email tetap pending.",
    );
    return { sent: 0, failed: 0 };
  }

  let claimQuery = admin
    .from("result_email_outbox")
    .update({ status: "sending" })
    .eq("attempt_id", attemptId)
    .in("status", ["pending", "failed"])
    .lt("attempts", MAX_ATTEMPTS);
  if (round !== undefined) {
    claimQuery = claimQuery.eq("round", round);
  }
  const claim = await claimQuery.select(
    "id, recipient_email, recipient_name, recipient_role, round, attempts",
  );

  const rows = (claim.data ?? []) as OutboxRow[];
  if (rows.length === 0) return { sent: 0, failed: 0 };

  const pdf = await generateResultPdf(attemptId);
  if (!pdf.ok) {
    await Promise.all(
      rows.map((row) => markFailed(row.id, row.attempts, pdf.error)),
    );
    return { sent: 0, failed: rows.length };
  }

  const content = emailContent(pdf.data, round ?? rows[0]?.round ?? 1);
  const attachment = {
    filename: pdf.data.fileName,
    content: Buffer.from(pdf.data.bytes),
    contentType: "application/pdf",
  };

  let sent = 0;
  let failed = 0;

  for (const row of rows) {
    try {
      await transport.sendMail({
        from: `"Bright Mandarin Online Test" <${process.env.GMAIL_USER?.trim()}>`,
        to: row.recipient_email,
        subject: content.subject,
        text: content.text,
        html: content.html,
        attachments: [attachment],
      });
      await markSent(row.id, row.attempts);
      sent += 1;
    } catch (error) {
      failed += 1;
      const message =
        error instanceof Error ? error.message : "Pengiriman gagal.";
      console.error("[result-email] gagal kirim", row.recipient_email, message);
      await markFailed(row.id, row.attempts, message);
    }
  }

  return { sent, failed };
}

/**
 * Titik masuk tunggal untuk dipanggil dari `after()` setelah attempt selesai.
 * Semua error ditelan dan dicatat agar tidak memengaruhi respons ke murid.
 */
export async function processResultEmails(attemptId: string, round = 1): Promise<void> {
  try {
    await queueResultEmails(attemptId, round);
    await sendPendingResultEmails(attemptId, round);
  } catch (error) {
    console.error("[result-email] proses gagal", attemptId, error);
  }
}

/**
 * Retry untuk Vercel Cron: mengembalikan baris `sending` yang macet, lalu
 * memproses attempt yang masih punya email pending/gagal.
 */
export async function retryPendingResultEmails(): Promise<{
  processed: number;
  sent: number;
  failed: number;
}> {
  const admin = createAdminClient();

  const staleCutoff = new Date(
    Date.now() - STALE_SEND_MINUTES * 60_000,
  ).toISOString();

  await admin
    .from("result_email_outbox")
    .update({
      status: "failed",
      last_error: "Pengiriman sebelumnya terhenti.",
    })
    .eq("status", "sending")
    .lt("updated_at", staleCutoff);

  const pending = await admin
    .from("result_email_outbox")
    .select("attempt_id, round")
    .in("status", ["pending", "failed"])
    .lt("attempts", MAX_ATTEMPTS)
    .order("created_at", { ascending: true })
    .limit(100);

  const pairKeys = new Map<string, { attemptId: string; round: number }>();
  for (const row of pending.data ?? []) {
    const key = `${row.attempt_id}:${row.round}`;
    if (!pairKeys.has(key)) {
      pairKeys.set(key, { attemptId: row.attempt_id, round: row.round });
    }
  }
  const pairs = [...pairKeys.values()].slice(0, RETRY_BATCH_ATTEMPTS);

  let sent = 0;
  let failed = 0;

  for (const pair of pairs) {
    await queueResultEmails(pair.attemptId, pair.round);
    const result = await sendPendingResultEmails(pair.attemptId, pair.round);
    sent += result.sent;
    failed += result.failed;
  }

  return { processed: pairs.length, sent, failed };
}

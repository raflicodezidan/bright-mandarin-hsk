import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { ArrowLeft } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { LinkButton } from "@/components/ui/link-button";
import { createClient } from "@/lib/supabase/server";
import { requireStudent } from "@/lib/auth";
import { formatDuration } from "@/lib/format";
import { isPast } from "@/lib/date";
import { processResultEmails } from "@/lib/result-email";
import { StartTestButton } from "./start-test-button";
import type { Database } from "@/lib/supabase/database.types";

export const metadata = { title: "Instruksi tes" };

type GeneratedTestDetail =
  Database["public"]["Functions"]["get_student_test_detail"]["Returns"][number];

// Kolom attempt berasal dari LEFT JOIN sehingga bisa null.
type StudentTestDetail = Omit<
  GeneratedTestDetail,
  "attempt_id" | "attempt_status" | "attempt_expires_at"
> & {
  attempt_id: string | null;
  attempt_status: Database["public"]["Enums"]["attempt_status"] | null;
  attempt_expires_at: string | null;
};

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#71717A]">
        {label}
      </dt>
      <dd className="font-mono text-[15px] font-medium tabular text-[#18181B]">
        {value}
      </dd>
    </div>
  );
}

export default async function TestInstructionsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireStudent();
  const { id } = await params;

  if (!z.string().uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_student_test_detail", {
    p_test_id: id,
  });

  const summary = ((data ?? []) as StudentTestDetail[])[0];
  if (error || !summary) notFound();

  if (summary.attempt_status === "in_progress") {
    if (!summary.attempt_id || !summary.attempt_expires_at) {
      redirect(`/tests/${id}/done`);
    }
    if (!isPast(summary.attempt_expires_at)) {
      redirect(`/tests/${id}/take`);
    }
    // Attempt sudah lewat waktu: finalisasi attempt milik murid ini saja.
    const attemptId = summary.attempt_id;
    await supabase.rpc("submit_attempt", {
      p_attempt_id: attemptId,
    });
    after(() => processResultEmails(attemptId));
  }
  if (summary.attempt_status) {
    redirect(`/tests/${id}/done`);
  }

  return (
    <>
      <header className="flex flex-col gap-1 pb-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#71717A]">
          Instruksi tes
        </p>
        <h1 className="text-[24px] font-bold leading-8 tracking-[-0.02em] text-[#18181B]">
          {summary.title}
        </h1>
      </header>

      <dl className="grid grid-cols-2 gap-4 border-y border-[#DCD9D0] py-5 sm:grid-cols-4">
        <Detail label="Level" value={`HSK ${summary.level}`} />
        <Detail label="Durasi" value={formatDuration(summary.duration_minutes)} />
        <Detail label="Listening" value={`${summary.listening_count} soal`} />
        <Detail label="Reading" value={`${summary.reading_count} soal`} />
      </dl>

      {summary.description ? (
        <p className="border-b border-[#DCD9D0] py-5 text-[13px] leading-6 text-[#52525B]">
          {summary.description}
        </p>
      ) : null}

      <div className="pt-5">
        <Alert tone="warning" title="Perhatian">
          Tes hanya dapat dikerjakan satu kali dan waktu tidak dapat dihentikan.
          Menutup tab atau kehilangan koneksi tidak menghentikan waktu.
        </Alert>
      </div>

      <div className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-start">
        <StartTestButton testId={id} />
        <LinkButton href="/tests" variant="secondary" size="lg">
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
          Kembali
        </LinkButton>
      </div>
    </>
  );
}

"use client";

import * as React from "react";
import { MessageSquare, Save, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { updateTeacherNotesAction } from "@/app/admin/results/actions";
import { cn } from "@/lib/utils";

export function AttemptTeacherNotesCard({
  attemptId,
  initialNotes,
  updatedAt,
}: {
  attemptId: string;
  initialNotes: string | null;
  updatedAt: string | null;
}) {
  const [notes, setNotes] = React.useState(initialNotes ?? "");
  const [isPending, startTransition] = React.useTransition();
  const [status, setStatus] = React.useState<"idle" | "saved" | "error">("idle");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const hasChanged = (initialNotes ?? "") !== notes.trim();

  function handleSave() {
    setStatus("idle");
    setErrorMessage(null);

    startTransition(async () => {
      const res = await updateTeacherNotesAction(attemptId, notes);
      if (res.ok) {
        setStatus("saved");
        setTimeout(() => setStatus("idle"), 3000);
      } else {
        setStatus("error");
        setErrorMessage(res.error);
      }
    });
  }

  return (
    <div className="rounded-[3px] border border-[#DCD9D0] bg-[#FFFFFF] p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare size={16} className="text-[#52525B]" />
          <h2 className="text-base font-semibold text-[#18181B]">
            Catatan Guru / Evaluasi & Saran
          </h2>
        </div>
        {updatedAt && (
          <span className="font-mono text-[11px] text-[#71717A]">
            Terakhir diubah: {new Date(updatedAt).toLocaleDateString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
          </span>
        )}
      </div>

      <p className="mb-3 text-xs text-[#71717A]">
        Berikan umpan balik atau rencana remedial untuk hasil tes ini. Catatan ini
        dapat dipantau oleh Owner dan staf pengajar.
      </p>

      <Textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Tuliskan catatan evaluasi murid (misal: Perlu penguatan kosakata Listening bab 2, atau sudah menguasai tata bahasa dengan baik)..."
        rows={3}
        className="w-full text-sm font-sans"
        disabled={isPending}
      />

      <div className="mt-3 flex items-center justify-between gap-3">
        <div>
          {status === "saved" && (
            <span className="flex items-center gap-1 text-xs font-medium text-[#1B5E3A]">
              <Check size={14} /> Catatan evaluasi tersimpan.
            </span>
          )}
          {status === "error" && (
            <span className="text-xs text-[#A62626] font-medium">
              {errorMessage ?? "Gagal menyimpan catatan."}
            </span>
          )}
        </div>

        <Button
          type="button"
          onClick={handleSave}
          disabled={isPending || !hasChanged}
          size="sm"
          className={cn(
            !hasChanged && "opacity-60",
          )}
        >
          <Save size={14} strokeWidth={1.5} />
          {isPending ? "Menyimpan..." : "Simpan Catatan"}
        </Button>
      </div>
    </div>
  );
}

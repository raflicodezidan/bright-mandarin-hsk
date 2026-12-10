"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { STORAGE_BUCKET } from "@/lib/storage-constants";
import {
  createRestoreUploadAction,
  restoreBackupAction,
} from "@/app/admin/backup/actions";

export function RestoreBackupDialog() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const [file, setFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [summary, setSummary] = React.useState<string[] | null>(null);

  function reset() {
    setFile(null);
    setError(null);
    setSummary(null);
  }

  function close() {
    if (pending) return;
    setOpen(false);
    reset();
  }

  function submit() {
    setError(null);
    if (!file) {
      setError("Pilih file ZIP backup terlebih dahulu.");
      return;
    }
    startTransition(async () => {
      const target = await createRestoreUploadAction();
      if (!target.ok) {
        setError(target.error);
        return;
      }
      const supabase = createClient();
      const uploaded = await supabase.storage
        .from(STORAGE_BUCKET)
        .uploadToSignedUrl(target.data.path, target.data.token, file, {
          contentType: "application/zip",
        });
      if (uploaded.error) {
        setError("Gagal mengunggah arsip. Periksa koneksi lalu coba lagi.");
        return;
      }
      const result = await restoreBackupAction({ path: target.data.path });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const lines = [
        `Tes dipulihkan: ${result.data.testCount} tes, ${result.data.questionCount} soal, ${result.data.mediaCount} file media.`,
      ];
      if (result.data.skippedMedia.length > 0) {
        lines.push(
          `${result.data.skippedMedia.length} media tidak ditemukan di arsip dan dilewati.`,
        );
      }
      lines.push("Tes hasil pulihan berstatus draf. Buka untuk memeriksa dan membukanya bila siap.");
      setSummary(lines);
      toast("Backup berhasil dipulihkan.");
      router.refresh();
    });
  }

  return (
    <>
      <Button
        variant="secondary"
        icon={<Upload size={15} strokeWidth={1.5} aria-hidden="true" />}
        onClick={() => setOpen(true)}
      >
        Pulihkan backup
      </Button>
      <Dialog
        open={open}
        onClose={close}
        presentation="drawer"
        title="Pulihkan bank soal dari backup"
        description="Unggah ZIP hasil tombol Backup bank soal. Tes dibuat ulang sebagai draf beserta soal, kunci, dan file medianya."
        footer={
          <>
            <Button variant="secondary" onClick={close} disabled={pending}>
              {summary ? "Tutup" : "Batal"}
            </Button>
            {!summary ? (
              <Button onClick={submit} loading={pending} disabled={!file}>
                Pulihkan
              </Button>
            ) : null}
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {error ? <Alert tone="error">{error}</Alert> : null}
          {summary ? (
            <Alert tone="success">
              <span className="flex flex-col gap-1">
                {summary.map((line, index) => (
                  <span key={index}>{line}</span>
                ))}
              </span>
            </Alert>
          ) : (
            <Field
              label="File ZIP backup"
              htmlFor="restore-backup-file"
              hint="Format: bright-mandarin-backup-YYYYMMDD-HHmm.zip dari tombol Backup bank soal."
              required
            >
              <input
                id="restore-backup-file"
                type="file"
                accept="application/zip,.zip"
                onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)}
                disabled={pending}
                className="block w-full text-sm text-text file:mr-3 file:rounded-[2px] file:border file:border-border file:bg-surface file:px-3 file:py-2 file:text-sm file:text-text"
              />
            </Field>
          )}
        </div>
      </Dialog>
    </>
  );
}

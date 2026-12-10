"use client";

import * as React from "react";
import { Download } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";

type BackupScopeTest = {
  id: string;
  title: string;
  level: number;
};

export function BackupDialog({ tests }: { tests: BackupScopeTest[] }) {
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const [scope, setScope] = React.useState<"all" | "selected">("all");
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [error, setError] = React.useState<string | null>(null);

  function reset() {
    setScope("all");
    setSelectedIds([]);
    setError(null);
  }

  function close() {
    if (pending) return;
    setOpen(false);
    reset();
  }

  function toggleTest(id: string, checked: boolean) {
    setSelectedIds((current) =>
      checked ? [...current, id] : current.filter((entry) => entry !== id),
    );
  }

  function download() {
    setError(null);
    startTransition(async () => {
      try {
        const params = new URLSearchParams();
        if (scope === "selected") {
          if (selectedIds.length === 0) {
            setError("Pilih minimal satu tes.");
            return;
          }
          params.set("tests", selectedIds.join(","));
        }
        const query = params.toString();
        const response = await fetch(
          `/admin/backup${query ? `?${query}` : ""}`,
          { headers: { Accept: "application/zip" } },
        );
        if (!response.ok) {
          let message = "Gagal mengunduh backup. Coba lagi.";
          try {
            const body = (await response.json()) as { error?: string };
            if (body.error) message = body.error;
          } catch {
            // respons bukan JSON; pakai pesan default
          }
          throw new Error(message);
        }
        const blob = await response.blob();
        const disposition = response.headers.get("Content-Disposition") ?? "";
        const fileName =
          /filename="([^"]+)"/.exec(disposition)?.[1] ??
          "bright-mandarin-backup.zip";
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = fileName;
        anchor.click();
        URL.revokeObjectURL(objectUrl);
        close();
      } catch (downloadError) {
        setError(
          downloadError instanceof Error
            ? downloadError.message
            : "Gagal mengunduh backup. Coba lagi.",
        );
      }
    });
  }

  return (
    <>
      <Button
        variant="secondary"
        icon={<Download size={15} strokeWidth={1.5} aria-hidden="true" />}
        onClick={() => setOpen(true)}
      >
        Backup bank soal
      </Button>
      <Dialog
        open={open}
        onClose={close}
        presentation="drawer"
        title="Backup bank soal"
        description="Unduh arsip ZIP berisi data tes, soal, kunci, dan file media. Khusus owner."
        footer={
          <>
            <Button variant="secondary" onClick={close} disabled={pending}>
              Batal
            </Button>
            <Button
              onClick={download}
              loading={pending}
              disabled={scope === "selected" && selectedIds.length === 0}
            >
              Unduh backup
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {error ? <Alert tone="error">{error}</Alert> : null}

          <fieldset className="flex flex-col gap-2">
            <legend className="text-xs font-medium text-text">Cakupan backup</legend>
            <label className="flex items-start gap-2 text-sm text-text">
              <input
                type="radio"
                name="backup-scope"
                checked={scope === "all"}
                onChange={() => setScope("all")}
                disabled={pending}
                className="mt-0.5 size-4 shrink-0 accent-[var(--color-primary)]"
              />
              <span>
                Seluruh bank soal
                <span className="block text-xs text-text-muted">
                  Semua tes, soal, kunci, dan media.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm text-text">
              <input
                type="radio"
                name="backup-scope"
                checked={scope === "selected"}
                onChange={() => setScope("selected")}
                disabled={pending}
                className="mt-0.5 size-4 shrink-0 accent-[var(--color-primary)]"
              />
              <span>
                Tes tertentu saja
                <span className="block text-xs text-text-muted">
                  Hanya tes yang dipilih beserta soal, kunci, dan medianya.
                </span>
              </span>
            </label>
          </fieldset>

          {scope === "selected" ? (
            <Field label="Pilih tes" htmlFor="backup-test-list">
              <div
                id="backup-test-list"
                className="max-h-64 overflow-y-auto rounded-[3px] border border-border"
              >
                {tests.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-text-muted">
                    Belum ada tes.
                  </p>
                ) : (
                  tests.map((test) => (
                    <label
                      key={test.id}
                      className="flex items-center gap-2 border-b border-border px-3 py-2 text-sm last:border-b-0"
                    >
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(test.id)}
                        onChange={(event) =>
                          toggleTest(test.id, event.target.checked)
                        }
                        disabled={pending}
                        className="size-4 shrink-0 accent-[var(--color-primary)]"
                      />
                      <span className="min-w-0 flex-1 truncate">{test.title}</span>
                      <span className="shrink-0 text-xs text-text-muted">
                        HSK {test.level}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </Field>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}

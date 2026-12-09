"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { MATERIALS_BUCKET } from "@/lib/storage-constants";
import {
  createMaterialUploadAction,
  saveMaterialAction,
} from "@/app/admin/materials/actions";

const MAX_BYTES = 20 * 1024 * 1024;

export function UploadMaterialDialog() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [level, setLevel] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  function reset() {
    setTitle("");
    setDescription("");
    setLevel("");
    setFile(null);
    setError(null);
  }

  function close() {
    if (pending) return;
    setOpen(false);
    reset();
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!file) {
      setError("Pilih file PDF materi.");
      return;
    }
    if (file.type !== "application/pdf" || !file.name.toLowerCase().endsWith(".pdf")) {
      setError("Materi harus berformat PDF.");
      return;
    }
    if (file.size < 1 || file.size > MAX_BYTES) {
      setError("Ukuran PDF maksimal 20 MB.");
      return;
    }

    startTransition(async () => {
      const target = await createMaterialUploadAction({
        fileName: file.name,
        contentType: "application/pdf",
        size: file.size,
      });
      if (!target.ok) {
        setError(target.error);
        return;
      }

      const supabase = createClient();
      const uploaded = await supabase.storage
        .from(MATERIALS_BUCKET)
        .uploadToSignedUrl(target.data.path, target.data.token, file, {
          contentType: "application/pdf",
        });
      if (uploaded.error) {
        setError("Gagal mengunggah file materi. Periksa koneksi lalu coba lagi.");
        return;
      }

      const saved = await saveMaterialAction({
        title,
        description,
        level: level === "" ? null : Number(level),
        storagePath: target.data.path,
        fileName: file.name,
        fileSize: file.size,
      });
      if (!saved.ok) {
        setError(saved.error);
        return;
      }

      toast("Materi berhasil diunggah.");
      setOpen(false);
      reset();
      router.refresh();
    });
  }

  return (
    <>
      <Button
        icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
        onClick={() => setOpen(true)}
      >
        Unggah materi
      </Button>
      <Dialog
        open={open}
        onClose={close}
        presentation="drawer"
        title="Unggah materi PDF"
        description="Materi disimpan privat dan hanya dapat dibuka di dalam aplikasi."
        footer={
          <>
            <Button variant="secondary" onClick={close} disabled={pending}>
              Batal
            </Button>
            <Button type="submit" form="upload-material-form" loading={pending}>
              Simpan
            </Button>
          </>
        }
      >
        <form
          id="upload-material-form"
          onSubmit={submit}
          className="flex flex-col gap-4"
        >
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field label="Judul materi" htmlFor="material-title" required>
            <Input
              id="material-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={200}
              required
              disabled={pending}
            />
          </Field>
          <Field label="Deskripsi" htmlFor="material-description">
            <Textarea
              id="material-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={1000}
              rows={3}
              disabled={pending}
            />
          </Field>
          <Field label="Level" htmlFor="material-level">
            <Select
              id="material-level"
              value={level}
              onChange={(event) => setLevel(event.target.value)}
              disabled={pending}
            >
              <option value="">Semua level</option>
              {[1, 2, 3, 4, 5, 6].map((value) => (
                <option key={value} value={value}>
                  HSK {value}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="File PDF"
            htmlFor="material-file"
            hint="Hanya PDF, maksimal 20 MB."
            required
          >
            <input
              id="material-file"
              type="file"
              accept="application/pdf,.pdf"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              required
              disabled={pending}
              className="block w-full text-sm text-text file:mr-3 file:rounded-[2px] file:border file:border-border file:bg-surface file:px-3 file:py-2 file:text-sm file:text-text"
            />
          </Field>
        </form>
      </Dialog>
    </>
  );
}

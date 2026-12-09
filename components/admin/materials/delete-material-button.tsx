"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { deleteMaterialAction } from "@/app/admin/materials/actions";

export function DeleteMaterialButton({
  materialId,
  title,
}: {
  materialId: string;
  title: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  function remove() {
    startTransition(async () => {
      const result = await deleteMaterialAction(materialId);
      if (!result.ok) {
        toast(result.error, "error");
        setOpen(false);
        return;
      }
      toast(`Materi "${title}" dihapus.`);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        aria-label={`Hapus materi ${title}`}
        onClick={() => setOpen(true)}
        className="rounded-sm p-2 text-text-muted hover:bg-surface-muted hover:text-[#A62626] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Hapus materi "${title}"?`}
        description="File PDF dan datanya akan dihapus permanen."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Batal
            </Button>
            <Button variant="danger" onClick={remove} loading={pending}>
              Hapus
            </Button>
          </>
        }
      >
        <p className="text-sm text-text-muted">
          Guru yang sedang membuka materi ini akan kehilangan akses.
        </p>
      </Dialog>
    </>
  );
}

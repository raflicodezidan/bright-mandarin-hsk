"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { deleteUnusedStorageFilesAction } from "@/app/admin/storage/actions";

export function CleanupUnusedButton() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  function cleanup() {
    startTransition(async () => {
      const result = await deleteUnusedStorageFilesAction();
      if (!result.ok) {
        toast(result.error, "error");
        setOpen(false);
        return;
      }
      toast(
        `${result.data.deletedCount} file tidak terpakai dihapus.`,
      );
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button
        type="button"
        variant="danger"
        size="sm"
        onClick={() => setOpen(true)}
      >
        Bersihkan yang tidak dipakai
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Bersihkan file tidak terpakai?"
        description="Hanya file yang sama sekali tidak dirujuk soal atau tes mana pun yang akan dihapus. File yang masih dipakai soal tidak disentuh."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Batal
            </Button>
            <Button variant="danger" onClick={cleanup} loading={pending}>
              Bersihkan
            </Button>
          </>
        }
      >
        <p className="text-sm text-text-muted">
          Tindakan ini tidak dapat dibatalkan. Pastikan tidak ada soal yang
          sedang disunting dengan file-file tersebut.
        </p>
      </Dialog>
    </>
  );
}

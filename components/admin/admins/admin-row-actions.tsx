"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  deleteAdminAction,
  resetAdminPasswordAction,
  setAdminEmailAction,
  toggleAdminActiveAction,
} from "@/app/admin/admins/actions";

export type AdminRow = {
  id: string;
  fullName: string;
  username: string;
  email?: string | null;
  isActive: boolean;
};

export function AdminRowActions({ admin }: { admin: AdminRow }) {
  const router = useRouter();
  const { toast } = useToast();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [menuPos, setMenuPos] = React.useState<{
    top: number;
    left: number;
  } | null>(null);
  const [dialog, setDialog] = React.useState<"email" | "reset" | "toggle" | "delete" | null>(null);
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const [password, setPassword] = React.useState("");
  const [email, setEmail] = React.useState("");
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const menuContentRef = React.useRef<HTMLDivElement | null>(null);
  const buttonRef = React.useRef<HTMLButtonElement | null>(null);

  const MENU_WIDTH = 176;

  React.useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (menuContentRef.current?.contains(target)) return;
      setMenuOpen(false);
    }
    function onScroll() {
      setMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
      window.addEventListener("resize", onScroll);
    };
  }, []);

  function toggleMenu() {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const estimatedHeight = 188;
    const openUp = rect.bottom + estimatedHeight > window.innerHeight;
    setMenuPos({
      top: openUp ? rect.top - estimatedHeight - 4 : rect.bottom + 4,
      left: Math.max(8, rect.right - MENU_WIDTH),
    });
    setMenuOpen(true);
  }

  function openDialog(next: NonNullable<typeof dialog>) {
    setMenuOpen(false);
    setError(null);
    setPassword("");
    setEmail(admin.email ?? "");
    setDialog(next);
  }

  function closeDialog() {
    setDialog(null);
    setError(null);
    setPassword("");
    setEmail("");
  }

  function resetPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await resetAdminPasswordAction({
        adminId: admin.id,
        password,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast("Password admin diperbarui.");
      closeDialog();
      router.refresh();
    });
  }

  function submitEmail(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await setAdminEmailAction({
        adminId: admin.id,
        email,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast("Email notifikasi admin disimpan.");
      closeDialog();
      router.refresh();
    });
  }

  function deleteAccount() {
    setError(null);
    startTransition(async () => {
      const result = await deleteAdminAction({ adminId: admin.id });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast("Admin dihapus.");
      closeDialog();
      router.refresh();
    });
  }

  function toggleActive() {
    setError(null);
    startTransition(async () => {
      const result = await toggleAdminActiveAction({
        adminId: admin.id,
        isActive: !admin.isActive,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast(
        admin.isActive ? "Admin dinonaktifkan." : "Admin diaktifkan kembali.",
      );
      closeDialog();
      router.refresh();
    });
  }

  return (
    <>
      <div ref={menuRef} className="relative inline-block text-left">
        <button
          ref={buttonRef}
          type="button"
          aria-label={`Aksi untuk ${admin.fullName}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={toggleMenu}
          onKeyDown={(event) => {
            if (event.key === "Escape") setMenuOpen(false);
          }}
          className="rounded-sm p-2 text-text-muted hover:bg-surface-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <MoreHorizontal size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        {menuOpen && menuPos
          ? createPortal(
              <div
                ref={menuContentRef}
                role="menu"
                style={{
                  position: "fixed",
                  top: menuPos.top,
                  left: menuPos.left,
                  width: MENU_WIDTH,
                }}
                className="z-50 flex flex-col rounded-[2px] border border-border bg-surface py-1"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="px-3 py-2 text-left text-sm hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                  onClick={() => openDialog("email")}
                >
                  Atur email notifikasi
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="px-3 py-2 text-left text-sm hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                  onClick={() => openDialog("reset")}
                >
                  Reset password
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="px-3 py-2 text-left text-sm hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                  onClick={() => openDialog("toggle")}
                >
                  {admin.isActive ? "Nonaktifkan" : "Aktifkan"}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="px-3 py-2 text-left text-sm text-accent hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                  onClick={() => openDialog("delete")}
                >
                  Hapus admin
                </button>
              </div>,
              document.body,
            )
          : null}
      </div>

      <Dialog
        open={dialog === "email"}
        onClose={closeDialog}
        title={`Atur email ${admin.fullName}?`}
        description="Laporan hasil tes murid akan dikirim ke email ini setelah murid selesai mengerjakan. Kosongkan bila admin tidak perlu menerima email."
        footer={
          <>
            <Button variant="secondary" onClick={closeDialog} disabled={pending}>
              Batal
            </Button>
            <Button
              type="submit"
              form={`set-admin-email-${admin.id}`}
              loading={pending}
            >
              Simpan email
            </Button>
          </>
        }
      >
        <form
          id={`set-admin-email-${admin.id}`}
          onSubmit={submitEmail}
          className="flex flex-col gap-4"
        >
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field
            label="Alamat email"
            htmlFor={`set-admin-email-input-${admin.id}`}
            hint="Hanya owner yang dapat mengubah email ini."
            required={false}
          >
            <Input
              id={`set-admin-email-input-${admin.id}`}
              type="email"
              autoComplete="off"
              placeholder="nama@contoh.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={254}
              disabled={pending}
            />
          </Field>
        </form>
      </Dialog>

      <Dialog
        open={dialog === "reset"}
        onClose={closeDialog}
        title={`Reset password ${admin.fullName}?`}
        description="Masukkan password baru untuk admin. Password lama tidak berlaku lagi."
        footer={
          <>
            <Button variant="secondary" onClick={closeDialog} disabled={pending}>
              Batal
            </Button>
            <Button
              type="submit"
              form={`reset-admin-password-${admin.id}`}
              loading={pending}
            >
              Simpan password
            </Button>
          </>
        }
      >
        <form
          id={`reset-admin-password-${admin.id}`}
          onSubmit={resetPassword}
          className="flex flex-col gap-4"
        >
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field
            label="Password baru"
            htmlFor={`reset-admin-password-input-${admin.id}`}
            hint="Minimal 8 karakter. Sampaikan password ini langsung kepada admin."
            required
          >
            <Input
              id={`reset-admin-password-input-${admin.id}`}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              maxLength={100}
              required
              disabled={pending}
            />
          </Field>
        </form>
      </Dialog>

      <Dialog
        open={dialog === "delete"}
        onClose={closeDialog}
        title={`Hapus ${admin.fullName}?`}
        description="Akun admin dihapus permanen dan tidak dapat masuk lagi. Tindakan ini tidak dapat dibatalkan."
        footer={
          <>
            <Button variant="secondary" onClick={closeDialog} disabled={pending}>
              Batal
            </Button>
            <Button variant="danger" onClick={deleteAccount} loading={pending}>
              Hapus admin
            </Button>
          </>
        }
      >
        {error ? <Alert tone="error">{error}</Alert> : null}
      </Dialog>

      <Dialog
        open={dialog === "toggle"}
        onClose={closeDialog}
        title={
          admin.isActive
            ? `Nonaktifkan ${admin.fullName}?`
            : `Aktifkan ${admin.fullName}?`
        }
        description={
          admin.isActive
            ? "Admin tidak dapat masuk sampai akun diaktifkan kembali."
            : "Admin dapat masuk kembali."
        }
        footer={
          <>
            <Button variant="secondary" onClick={closeDialog} disabled={pending}>
              Batal
            </Button>
            <Button
              variant={admin.isActive ? "danger" : "primary"}
              onClick={toggleActive}
              loading={pending}
            >
              {admin.isActive ? "Nonaktifkan" : "Aktifkan"}
            </Button>
          </>
        }
      >
        {error ? <Alert tone="error">{error}</Alert> : null}
      </Dialog>
    </>
  );
}

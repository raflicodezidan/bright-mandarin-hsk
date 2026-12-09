"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AvatarUploadButton, UserAvatar } from "@/components/ui/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { updateProfileEmailAction } from "@/app/admin/settings/actions";

export function SettingsProfileForm({
  profile,
}: {
  profile: {
    id: string;
    fullName: string;
    username: string;
    avatarPath: string | null;
    email: string | null;
    role: "owner" | "admin" | "teacher";
    isActive: boolean;
    joinedAt: string;
  };
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [avatarPath, setAvatarPath] = React.useState<string | null>(
    profile.avatarPath,
  );
  const [email, setEmail] = React.useState(profile.email ?? "");
  const [emailError, setEmailError] = React.useState<string | null>(null);
  const [savingEmail, startEmailTransition] = React.useTransition();

  function saveEmail(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEmailError(null);

    startEmailTransition(async () => {
      const result = await updateProfileEmailAction({ email });
      if (!result.ok) {
        setEmailError(result.error);
        return;
      }
      toast("Email notifikasi disimpan.");
      router.refresh();
    });
  }

  const roleLabel =
    profile.role === "owner"
      ? "Owner"
      : profile.role === "admin"
        ? "Admin"
        : "Guru";

  return (
    <div className="overflow-hidden rounded-[3px] border border-border bg-[#FFFFFF]">
      <div className="flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center">
        <UserAvatar
          name={profile.fullName}
          avatarPath={avatarPath}
          size="2xl"
        />
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold text-text">
            {profile.fullName}
          </h2>
          <p className="mt-1 truncate font-mono text-xs text-text-muted">
            @{profile.username}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone="primary">{roleLabel}</Badge>
            {profile.isActive ? (
              <Badge tone="success">Aktif</Badge>
            ) : (
              <Badge tone="muted">Nonaktif</Badge>
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-border p-5">
        <h3 className="text-sm font-semibold text-text">Foto profil</h3>
        <p className="mt-1 text-xs leading-5 text-text-muted">
          Foto ini tampil di sidebar, laporan nilai, dan halaman murid. Gunakan
          foto yang jelas agar mudah dikenali.
        </p>
        <div className="mt-4">
          <AvatarUploadButton
            name={profile.fullName}
            currentAvatarPath={avatarPath}
            onUpdated={setAvatarPath}
            showAvatar={false}
          />
        </div>
      </div>

      <div className="border-t border-border p-5">
        <h3 className="text-sm font-semibold text-text">Email notifikasi</h3>
        <p className="mt-1 text-xs leading-5 text-text-muted">
          Laporan hasil tes murid akan dikirim ke email ini setelah murid selesai
          mengerjakan. Kosongkan bila belum ingin menerima email.
        </p>
        <form onSubmit={saveEmail} className="mt-4 flex flex-col gap-3">
          <Field label="Alamat email" htmlFor="profile-email">
            <Input
              id="profile-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nama@contoh.com"
              maxLength={254}
              disabled={savingEmail}
              autoComplete="email"
            />
          </Field>
          {emailError ? (
            <p className="text-xs font-medium text-accent" role="alert">
              {emailError}
            </p>
          ) : null}
          <div>
            <Button type="submit" size="sm" loading={savingEmail}>
              Simpan email
            </Button>
          </div>
        </form>
      </div>

      <div className="border-t border-border px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-text-muted">Bergabung sejak</span>
          <span className="font-mono text-xs text-text">
            {profile.joinedAt}
          </span>
        </div>
      </div>
    </div>
  );
}

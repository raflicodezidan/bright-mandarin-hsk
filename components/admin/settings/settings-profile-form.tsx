"use client";

import * as React from "react";
import { AvatarUploadButton, UserAvatar } from "@/components/ui/user-avatar";
import { Badge } from "@/components/ui/badge";

export function SettingsProfileForm({
  profile,
}: {
  profile: {
    id: string;
    fullName: string;
    username: string;
    avatarPath: string | null;
    role: "owner" | "admin" | "teacher";
    isActive: boolean;
    joinedAt: string;
  };
}) {
  const [avatarPath, setAvatarPath] = React.useState<string | null>(
    profile.avatarPath,
  );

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

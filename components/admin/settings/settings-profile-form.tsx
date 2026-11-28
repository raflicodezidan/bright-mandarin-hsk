"use client";

import * as React from "react";
import { AvatarUploadButton } from "@/components/ui/user-avatar";
import { Badge } from "@/components/ui/badge";

export function SettingsProfileForm({
  profile,
}: {
  profile: {
    id: string;
    fullName: string;
    username: string;
    avatarPath: string | null;
    role: "owner" | "admin" | "teacher" | "student";
  };
}) {
  const roleLabel =
    profile.role === "owner"
      ? "Owner"
      : profile.role === "admin"
        ? "Admin"
        : "Guru Pengajar";

  return (
    <div className="flex flex-col gap-6 rounded-[3px] border border-[#DCD9D0] bg-[#FFFFFF] p-6">
      <div>
        <h2 className="text-base font-semibold text-[#18181B]">
          Foto Profil Anda
        </h2>
        <p className="mt-1 text-xs text-[#71717A]">
          Foto profil ini akan ditampilkan pada sistem, laporan pengerjaan murid, dan dashboard.
          Gambar otomatis dikompresi ke WebP 256px agar hemat ruang penyimpanan.
        </p>

        <div className="mt-4">
          <AvatarUploadButton
            name={profile.fullName}
            currentAvatarPath={profile.avatarPath}
          />
        </div>
      </div>

      <div className="border-t border-[#DCD9D0] pt-5">
        <h2 className="text-base font-semibold text-[#18181B]">
          Informasi Akun
        </h2>
        <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1 rounded-[2px] border border-[#DCD9D0] bg-[#F8F7F3] p-3">
            <dt className="text-xs text-[#71717A]">Nama Lengkap</dt>
            <dd className="text-sm font-medium text-[#18181B]">
              {profile.fullName}
            </dd>
          </div>

          <div className="flex flex-col gap-1 rounded-[2px] border border-[#DCD9D0] bg-[#F8F7F3] p-3">
            <dt className="text-xs text-[#71717A]">Username</dt>
            <dd className="font-mono text-sm font-medium text-[#18181B]">
              @{profile.username}
            </dd>
          </div>

          <div className="flex flex-col gap-1 rounded-[2px] border border-[#DCD9D0] bg-[#F8F7F3] p-3 sm:col-span-2">
            <dt className="text-xs text-[#71717A]">Peran Sistem</dt>
            <dd className="flex items-center gap-2 text-sm font-medium text-[#18181B]">
              <span>{roleLabel}</span>
              <Badge tone="primary">Akses Penuh</Badge>
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

"use client";

import * as React from "react";
import Image from "next/image";
import { UserAvatar, AvatarUploadButton } from "@/components/ui/user-avatar";

export type StudentShellProps = {
  children: React.ReactNode;
  userName?: string;
  avatarPath?: string | null;
  logout?: React.ReactNode;
};

export function StudentShell({ children, userName, avatarPath, logout }: StudentShellProps) {
  const [profileModal, setProfileModal] = React.useState(false);

  return (
    <div className="min-h-screen bg-[#F4F3EF] text-[#18181B]">
      <header className="sticky top-0 z-30 h-[72px] border-b border-[#DCD9D0] bg-[#FAF9F5]">
        <div className="flex h-full w-full items-center justify-between gap-4 px-6 sm:px-10 lg:px-14">
          <div className="flex min-w-0 items-center">
            <Image
              src="/logo-bright-mandarin-horizontal.png"
              alt="Bright Mandarin"
              width={633}
              height={234}
              priority
              className="h-11 w-auto mix-blend-multiply sm:h-12"
            />
          </div>
          <div className="flex shrink-0 items-center">
            {userName ? (
              <button
                type="button"
                onClick={() => setProfileModal((v) => !v)}
                className="flex items-center gap-2.5 rounded-[2px] p-1 transition-colors hover:bg-[#ECEAE3] text-left"
                title="Klik untuk ubah foto profil"
              >
                <UserAvatar
                  name={userName}
                  avatarPath={avatarPath}
                  size="sm"
                />
                <span className="max-w-40 truncate text-[14px] font-medium text-[#18181B]">
                  {userName}
                </span>
              </button>
            ) : null}
            {userName ? (
              <span aria-hidden="true" className="mx-4 h-5 w-[1px] bg-[#DCD9D0]" />
            ) : null}
            {logout}
          </div>
        </div>
      </header>

      {/* Modal Popup Foto Profil Murid */}
      {profileModal && userName && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 p-4">
          <div className="w-full max-w-sm rounded-[3px] border border-[#DCD9D0] bg-[#FFFFFF] p-5 shadow-sm">
            <h2 className="mb-1 text-base font-semibold text-[#18181B]">
              Foto Profil Murid
            </h2>
            <p className="mb-4 text-xs text-[#71717A]">
              Foto profil ini akan terlihat oleh Guru dan pengajar Bright Mandarin.
            </p>

            <AvatarUploadButton
              name={userName}
              currentAvatarPath={avatarPath}
            />

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setProfileModal(false)}
                className="rounded-[2px] border border-[#DCD9D0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F4F3EF]"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="w-full px-6 py-10 sm:px-10 lg:px-14">{children}</main>
    </div>
  );
}

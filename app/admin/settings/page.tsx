import * as React from "react";
import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { SettingsProfileForm } from "@/components/admin/settings/settings-profile-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { logoutAction } from "@/app/(auth)/login/actions";

export const metadata = {
  title: "Pengaturan · Bright Mandarin",
};

function InfoRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="text-sm text-text">{children}</dd>
    </div>
  );
}

export default async function AdminSettingsPage() {
  const profile = await requireStaff();
  const staffRole: "owner" | "admin" | "teacher" =
    profile.role === "teacher"
      ? "teacher"
      : profile.role === "admin"
        ? "admin"
        : "owner";

  const roleLabel =
    staffRole === "owner"
      ? "Owner"
      : staffRole === "admin"
        ? "Admin"
        : "Guru";

  return (
    <>
      <PageHeader
        title="Pengaturan"
        description="Kelola profil, foto, dan informasi akun Anda."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:items-start">
        <div className="lg:sticky lg:top-24">
          <SettingsProfileForm
            profile={{
              id: profile.id,
              fullName: profile.full_name,
              username: profile.username,
              avatarPath: profile.avatar_path,
              email: profile.email,
              role: staffRole,
              isActive: profile.is_active,
              joinedAt: formatDate(profile.created_at),
            }}
          />
        </div>

        <div className="flex flex-col gap-6">
          <section
            aria-labelledby="informasi-akun"
            className="overflow-hidden rounded-[3px] border border-border bg-[#FFFFFF]"
          >
            <div className="border-b border-border px-5 py-4">
              <h2
                id="informasi-akun"
                className="text-base font-semibold text-text"
              >
                Informasi akun
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                Data akun yang tercatat di sistem.
              </p>
            </div>

            <dl className="divide-y divide-border">
              <InfoRow label="Nama lengkap">{profile.full_name}</InfoRow>
              <InfoRow label="Username">
                <span className="font-mono text-xs">@{profile.username}</span>
              </InfoRow>
              <InfoRow label="Email notifikasi">
                {profile.email ? (
                  <span className="font-mono text-xs">{profile.email}</span>
                ) : (
                  <span className="text-xs text-text-muted">Belum diisi</span>
                )}
              </InfoRow>
              <InfoRow label="Peran">
                <Badge tone="primary">{roleLabel}</Badge>
              </InfoRow>
              <InfoRow label="Status akun">
                {profile.is_active ? (
                  <Badge tone="success">Aktif</Badge>
                ) : (
                  <Badge tone="muted">Nonaktif</Badge>
                )}
              </InfoRow>
              <InfoRow label="Terdaftar sejak">
                <span className="font-mono text-xs">
                  {formatDate(profile.created_at)}
                </span>
              </InfoRow>
            </dl>
          </section>

          <section
            aria-labelledby="keamanan-akun"
            className="overflow-hidden rounded-[3px] border border-border bg-[#FFFFFF]"
          >
            <div className="border-b border-border px-5 py-4">
              <h2
                id="keamanan-akun"
                className="text-base font-semibold text-text"
              >
                Keamanan akun
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                Kelola akses dan sesi yang sedang aktif.
              </p>
            </div>

            <div className="divide-y divide-border">
              <div className="flex flex-col gap-3 px-5 py-4 xl:flex-row xl:items-center xl:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">Password</p>
                  <p className="mt-1 max-w-xl text-xs leading-5 text-text-muted">
                    Password dikelola oleh owner atau admin. Hubungi mereka jika
                    perlu melakukan reset.
                  </p>
                </div>
                <Badge tone="muted">Terkelola</Badge>
              </div>

              <div className="flex flex-col gap-3 px-5 py-4 xl:flex-row xl:items-center xl:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">
                    Sesi perangkat ini
                  </p>
                  <p className="mt-1 max-w-xl text-xs leading-5 text-text-muted">
                    Anda masuk sebagai @{profile.username}. Keluar untuk
                    mengakhiri sesi pada perangkat ini.
                  </p>
                </div>
                <form action={logoutAction}>
                  <Button type="submit" variant="secondary" size="sm">
                    Keluar
                  </Button>
                </form>
              </div>
            </div>
          </section>

          <section
            aria-labelledby="tips-foto"
            className="rounded-[3px] border border-border bg-surface px-5 py-4"
          >
            <h2 id="tips-foto" className="text-sm font-semibold text-text">
              Tips foto profil
            </h2>
            <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4 text-xs leading-5 text-text-muted">
              <li>Gunakan foto wajah dengan pencahayaan yang cukup.</li>
              <li>Pilih gambar persegi agar tidak terpotong.</li>
              <li>Ukuran minimum 256 × 256 piksel.</li>
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}

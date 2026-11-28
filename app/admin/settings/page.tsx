import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { SettingsProfileForm } from "@/components/admin/settings/settings-profile-form";

export const metadata = {
  title: "Pengaturan Akun · Bright Mandarin",
};

export default async function AdminSettingsPage() {
  const profile = await requireStaff();
  const supabase = await createClient();

  const { data: userProfile } = await supabase
    .from("profiles")
    .select("id, full_name, username, avatar_path, role, is_active, created_at")
    .eq("id", profile.id)
    .single();

  return (
    <>
      <PageHeader
        title="Pengaturan Akun"
        description="Kelola informasi akun dan foto profil Anda."
      />

      <div className="max-w-2xl">
        {userProfile && (
          <SettingsProfileForm
            profile={{
              id: userProfile.id,
              fullName: userProfile.full_name,
              username: userProfile.username,
              avatarPath: userProfile.avatar_path,
              role: userProfile.role,
            }}
          />
        )}
      </div>
    </>
  );
}

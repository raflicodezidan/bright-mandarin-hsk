"use server";

import { revalidatePath } from "next/cache";
import { getSessionProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { profileEmailSchema } from "@/lib/validation/profile";

export type ProfileActionResult = { ok: true } | { ok: false; error: string };

/**
 * Email untuk pengiriman laporan hasil tes. Owner, admin, dan guru dapat
 * mengisi sendiri lewat halaman pengaturan; kolom lain tidak diubah.
 */
export async function updateProfileEmailAction(input: {
  email: string;
}): Promise<ProfileActionResult> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Akses ditolak. Sesi berakhir." };

  const parsed = profileEmailSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Email tidak valid.",
    };
  }

  const email = parsed.data.email ? parsed.data.email.toLowerCase() : null;
  const admin = createAdminClient();
  const { error } = await admin
    .from("profiles")
    .update({ email })
    .eq("id", session.userId);

  if (error) {
    console.error("[settings] gagal menyimpan email", error);
    return { ok: false, error: "Gagal menyimpan email. Coba lagi." };
  }

  revalidatePath("/admin/settings");
  revalidatePath("/admin");
  return { ok: true };
}

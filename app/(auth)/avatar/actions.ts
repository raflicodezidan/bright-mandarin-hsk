"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { getSessionProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKET } from "@/lib/storage-constants";

const AVATAR_MIMES = ["image/webp", "image/jpeg", "image/png"] as const;
const MAX_AVATAR_BYTES = 500 * 1024; // 500 KB setelah kompresi (normalnya ~20-50 KB)

export type UpdateAvatarResult =
  | { ok: true; avatarUrl: string; avatarPath: string }
  | { ok: false; error: string };

export async function uploadAvatarAction(
  formData: FormData,
): Promise<UpdateAvatarResult> {
  const session = await getSessionProfile();
  if (!session) {
    return { ok: false, error: "Akses ditolak. Sesi login berakhir." };
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, error: "File foto profil tidak ditemukan." };
  }

  if (file.size < 1) {
    return { ok: false, error: "File foto profil kosong." };
  }

  if (file.size > MAX_AVATAR_BYTES) {
    return { ok: false, error: "Ukuran gambar terlalu besar setelah kompresi." };
  }

  const mime = file.type;
  if (!AVATAR_MIMES.includes(mime as (typeof AVATAR_MIMES)[number])) {
    return { ok: false, error: "Format foto profil harus WebP, JPG, atau PNG." };
  }

  const ext = mime === "image/webp" ? "webp" : mime === "image/png" ? "png" : "jpg";
  const avatarPath = `avatars/${randomUUID()}.${ext}`;

  const admin = createAdminClient();
  const buffer = Buffer.from(await file.arrayBuffer());

  // Hapus avatar lama milik user jika ada
  const oldPath = session.profile.avatar_path;
  if (oldPath && oldPath.startsWith("avatars/")) {
    await admin.storage.from(STORAGE_BUCKET).remove([oldPath]);
  }

  // Upload avatar baru
  const uploadRes = await admin.storage
    .from(STORAGE_BUCKET)
    .upload(avatarPath, buffer, {
      contentType: mime,
      upsert: false,
    });

  if (uploadRes.error) {
    return { ok: false, error: "Gagal menyimpan foto profil ke storage." };
  }

  // Update profil pengguna
  const supabase = await createClient();
  const { error: dbError } = await supabase.rpc("update_profile_avatar", {
    p_avatar_path: avatarPath,
  });

  if (dbError) {
    return { ok: false, error: "Gagal memperbarui profil pengguna." };
  }

  revalidatePath("/", "layout");
  return {
    ok: true,
    avatarPath,
    avatarUrl: `/api/media?path=${encodeURIComponent(avatarPath)}`,
  };
}

export async function removeAvatarAction(): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getSessionProfile();
  if (!session) {
    return { ok: false, error: "Akses ditolak." };
  }

  const oldPath = session.profile.avatar_path;
  if (oldPath && oldPath.startsWith("avatars/")) {
    const admin = createAdminClient();
    await admin.storage.from(STORAGE_BUCKET).remove([oldPath]);
  }

  const supabase = await createClient();
  const { error: dbError } = await supabase
    .from("profiles")
    .update({ avatar_path: null })
    .eq("id", session.profile.id);

  if (dbError) {
    return { ok: false, error: "Gagal menghapus foto profil." };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

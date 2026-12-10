"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getSessionProfile, isOwnerRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKET } from "@/lib/storage-constants";
import { restoreQuestionBankBackup } from "@/lib/restore";

export type RestoreBackupResult =
  | {
      ok: true;
      data: {
        testCount: number;
        questionCount: number;
        mediaCount: number;
        skippedMedia: string[];
      };
    }
  | { ok: false; error: string };

async function guardOwner(): Promise<{ userId: string } | { error: string }> {
  const session = await getSessionProfile();
  if (
    !session ||
    !isOwnerRole(session.profile.role) ||
    !session.profile.is_active
  ) {
    return { error: "Hanya owner yang dapat memulihkan backup." };
  }
  return { userId: session.userId };
}

/**
 * Menyiapkan URL unggah bertanda tangan agar ZIP backup (puluhan MB) langsung
 * dikirim browser ke Storage, bukan melewati Server Action (batas bodi Vercel).
 */
export async function createRestoreUploadAction(): Promise<
  | { ok: true; data: { path: string; token: string } }
  | { ok: false; error: string }
> {
  const guard = await guardOwner();
  if ("error" in guard) return { ok: false, error: guard.error };

  const path = `backups/restore-${randomUUID()}.zip`;
  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from(STORAGE_BUCKET)
    .createSignedUploadUrl(path);

  if (error || !data?.token) {
    console.error("[backup] gagal menyiapkan unggahan pulihan", error);
    return { ok: false, error: "Gagal menyiapkan unggahan. Coba lagi." };
  }
  return { ok: true, data: { path, token: data.token } };
}

/**
 * Memulihkan bank soal dari ZIP yang sudah diunggah: tes dibuat ulang sebagai
 * draf (ID dan file media baru), lalu ZIP sementara dibersihkan.
 */
export async function restoreBackupAction(input: {
  path: string;
}): Promise<RestoreBackupResult> {
  const guard = await guardOwner();
  if ("error" in guard) return { ok: false, error: guard.error };

  if (!/^backups\/restore-[0-9a-f-]{36}\.zip$/.test(input.path)) {
    return { ok: false, error: "Path arsip pulihan tidak valid." };
  }

  const admin = createAdminClient();
  const downloaded = await admin.storage
    .from(STORAGE_BUCKET)
    .download(input.path);
  if (downloaded.error || !downloaded.data) {
    return { ok: false, error: "File arsip pulihan tidak ditemukan." };
  }

  try {
    const result = await restoreQuestionBankBackup(
      await downloaded.data.arrayBuffer(),
      guard.userId,
    );
    await admin.storage.from(STORAGE_BUCKET).remove([input.path]);
    revalidatePath("/admin/tests");
    revalidatePath("/admin");
    return { ok: true, data: result };
  } catch (error) {
    console.error("[backup] gagal memulihkan", error);
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Gagal memulihkan backup. Periksa kembali file ZIP-nya.",
    };
  }
}

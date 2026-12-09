"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getSessionProfile, isOwnerRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { MATERIALS_BUCKET } from "@/lib/storage";
import {
  materialDraftSchema,
  materialUpdateSchema,
  materialUploadSchema,
} from "@/lib/validation/materials";

export type MaterialActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

async function guardOwner(): Promise<{ ok: false; error: string } | null> {
  const session = await getSessionProfile();
  if (!session || !isOwnerRole(session.profile.role) || !session.profile.is_active) {
    return { ok: false, error: "Hanya owner yang dapat mengelola materi." };
  }
  return null;
}

function revalidateMaterials() {
  revalidatePath("/admin/materials");
}

export async function createMaterialUploadAction(input: {
  fileName: string;
  contentType: string;
  size: number;
}): Promise<MaterialActionResult<{ path: string; token: string }>> {
  const denied = await guardOwner();
  if (denied) return denied;

  const parsed = materialUploadSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "File materi tidak valid.",
    };
  }

  const path = `materials/${randomUUID()}.pdf`;
  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from(MATERIALS_BUCKET)
    .createSignedUploadUrl(path);

  if (error || !data?.token) {
    console.error("[materials] gagal menyiapkan unggahan", error);
    return { ok: false, error: "Gagal menyiapkan unggahan materi. Coba lagi." };
  }

  return { ok: true, data: { path, token: data.token } };
}

export async function saveMaterialAction(input: {
  title: string;
  description: string;
  level: number | null;
  storagePath: string;
  fileName: string;
  fileSize: number;
}): Promise<MaterialActionResult<{ id: string }>> {
  const denied = await guardOwner();
  if (denied) return denied;

  const parsed = materialDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Data materi tidak valid.",
    };
  }

  const admin = createAdminClient();
  const object = await admin.storage
    .from(MATERIALS_BUCKET)
    .createSignedUrl(parsed.data.storagePath, 60);
  if (object.error || !object.data?.signedUrl) {
    return { ok: false, error: "File materi tidak ditemukan. Unggah ulang." };
  }

  const session = await getSessionProfile();
  const inserted = await admin
    .from("materials")
    .insert({
      title: parsed.data.title,
      description: parsed.data.description,
      level: parsed.data.level,
      storage_path: parsed.data.storagePath,
      file_name: parsed.data.fileName,
      file_size: parsed.data.fileSize,
      uploaded_by: session?.profile.id ?? null,
    })
    .select("id")
    .single();

  if (inserted.error || !inserted.data) {
    console.error("[materials] gagal menyimpan materi", inserted.error);
    await admin.storage.from(MATERIALS_BUCKET).remove([parsed.data.storagePath]);
    return { ok: false, error: "Gagal menyimpan materi. Coba lagi." };
  }

  revalidateMaterials();
  return { ok: true, data: { id: inserted.data.id } };
}

export async function updateMaterialAction(input: {
  materialId: string;
  title: string;
  description: string;
  level: number | null;
}): Promise<MaterialActionResult> {
  const denied = await guardOwner();
  if (denied) return denied;

  const parsed = materialUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Data materi tidak valid.",
    };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("materials")
    .update({
      title: parsed.data.title,
      description: parsed.data.description,
      level: parsed.data.level,
    })
    .eq("id", parsed.data.materialId);

  if (error) return { ok: false, error: "Gagal menyimpan perubahan materi." };

  revalidateMaterials();
  revalidatePath(`/admin/materials/${parsed.data.materialId}`);
  return { ok: true, data: undefined };
}

export async function deleteMaterialAction(
  materialId: string,
): Promise<MaterialActionResult> {
  const denied = await guardOwner();
  if (denied) return denied;

  if (!/^[0-9a-f-]{36}$/i.test(materialId)) {
    return { ok: false, error: "Materi tidak valid." };
  }

  const admin = createAdminClient();
  const existing = await admin
    .from("materials")
    .select("id, storage_path")
    .eq("id", materialId)
    .maybeSingle();

  if (!existing.data) return { ok: false, error: "Materi tidak ditemukan." };

  const removed = await admin.from("materials").delete().eq("id", materialId);
  if (removed.error) return { ok: false, error: "Gagal menghapus materi." };

  await admin.storage.from(MATERIALS_BUCKET).remove([existing.data.storage_path]);

  revalidateMaterials();
  return { ok: true, data: undefined };
}

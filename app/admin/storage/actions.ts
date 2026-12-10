"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { deleteStorageFile, deleteUnusedStorageFiles } from "@/lib/storage";
import { isOwnerRole, requireAdmin } from "@/lib/auth";

const pathSchema = z.string().min(1).max(512);

export async function deleteStorageFileAction(
  path: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin();

  const parsed = pathSchema.safeParse(path);
  if (!parsed.success) {
    return { ok: false, error: "Path file tidak valid." };
  }

  const result = await deleteStorageFile(parsed.data);
  if (result.ok) {
    revalidatePath("/admin/storage");
    revalidatePath("/admin");
  }
  return result;
}

export async function deleteUnusedStorageFilesAction(): Promise<
  | { ok: true; data: { deletedCount: number; freedBytes: number } }
  | { ok: false; error: string }
> {
  const profile = await requireAdmin();
  if (!isOwnerRole(profile.role)) {
    return {
      ok: false,
      error: "Hanya owner yang dapat membersihkan penyimpanan.",
    };
  }

  const result = await deleteUnusedStorageFiles();
  if (result.ok) {
    revalidatePath("/admin/storage");
    revalidatePath("/admin");
  }
  return result;
}

"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionProfile, isOwnerRole } from "@/lib/auth";
import { profileEmailSchema } from "@/lib/validation/profile";
import {
  adminIdSchema,
  createAdminAccountSchema,
  resetAdminPasswordSchema,
  toggleAdminSchema,
} from "@/lib/validation/admins";

export type AdminAccountActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

async function guardOwner(): Promise<{ ok: false; error: string } | null> {
  const session = await getSessionProfile();
  if (!session || !isOwnerRole(session.profile.role) || !session.profile.is_active) {
    return { ok: false, error: "Hanya owner yang dapat mengelola akun admin." };
  }
  return null;
}

function emailFor(username: string): string {
  const domain =
    process.env.STUDENT_EMAIL_DOMAIN ?? "students.brightmandarin.local";
  return `${username}@${domain}`;
}

function revalidateAdminPages() {
  revalidatePath("/admin");
  revalidatePath("/admin/admins");
}

export async function createAdminAction(input: {
  fullName: string;
  username: string;
  password: string;
}): Promise<AdminAccountActionResult<{ username: string; password: string }>> {
  const denied = await guardOwner();
  if (denied) return denied;

  const parsed = createAdminAccountSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const admin = createAdminClient();
  const email = emailFor(parsed.data.username);

  const existing = await admin
    .from("profiles")
    .select("id")
    .eq("username", parsed.data.username)
    .maybeSingle();

  if (existing.data) {
    return { ok: false, error: "Username sudah dipakai." };
  }

  const created = await admin.auth.admin.createUser({
    email,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: { username: parsed.data.username },
  });

  if (created.error || !created.data.user) {
    if (/already|registered|exists/i.test(created.error?.message ?? "")) {
      return { ok: false, error: "Username sudah dipakai." };
    }
    return { ok: false, error: "Gagal membuat akun. Coba lagi." };
  }

  const profile = await admin.from("profiles").insert({
    id: created.data.user.id,
    username: parsed.data.username,
    full_name: parsed.data.fullName,
    role: "admin",
    is_active: true,
  });

  if (profile.error) {
    await admin.auth.admin.deleteUser(created.data.user.id);
    return { ok: false, error: "Gagal menyimpan profil admin. Coba lagi." };
  }

  revalidateAdminPages();
  return {
    ok: true,
    data: {
      username: parsed.data.username,
      password: parsed.data.password,
    },
  };
}

export async function toggleAdminActiveAction(input: {
  adminId: string;
  isActive: boolean;
}): Promise<AdminAccountActionResult> {
  const denied = await guardOwner();
  if (denied) return denied;

  const parsed = toggleAdminSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Data tidak valid." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("profiles")
    .update({ is_active: parsed.data.isActive })
    .eq("id", parsed.data.adminId)
    .eq("role", "admin");

  if (error) return { ok: false, error: "Gagal mengubah status admin." };

  revalidateAdminPages();
  return { ok: true, data: undefined };
}

export async function resetAdminPasswordAction(input: {
  adminId: string;
  password: string;
}): Promise<AdminAccountActionResult> {
  const denied = await guardOwner();
  if (denied) return denied;

  const parsed = resetAdminPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  // Pastikan id menunjuk akun admin, bukan owner/guru/murid.
  const idCheck = adminIdSchema.safeParse({ adminId: input.adminId });
  if (!idCheck.success) return { ok: false, error: "Data tidak valid." };

  const admin = createAdminClient();
  const target = await admin
    .from("profiles")
    .select("id")
    .eq("id", parsed.data.adminId)
    .eq("role", "admin")
    .maybeSingle();

  if (!target.data) return { ok: false, error: "Admin tidak ditemukan." };

  const updated = await admin.auth.admin.updateUserById(parsed.data.adminId, {
    password: parsed.data.password,
  });

  if (updated.error) return { ok: false, error: "Gagal mereset password." };

  revalidateAdminPages();
  return { ok: true, data: undefined };
}

/**
 * Email notifikasi laporan hasil tes admin. Hanya owner yang boleh mengubah.
 */
export async function setAdminEmailAction(input: {
  adminId: string;
  email: string;
}): Promise<AdminAccountActionResult> {
  const denied = await guardOwner();
  if (denied) return denied;

  const idParsed = adminIdSchema.safeParse(input);
  if (!idParsed.success) return { ok: false, error: "Data tidak valid." };

  const emailParsed = profileEmailSchema.safeParse({ email: input.email });
  if (!emailParsed.success) {
    return {
      ok: false,
      error: emailParsed.error.issues[0]?.message ?? "Email tidak valid.",
    };
  }

  const email = emailParsed.data.email
    ? emailParsed.data.email.toLowerCase()
    : null;

  const admin = createAdminClient();
  const { error } = await admin
    .from("profiles")
    .update({ email })
    .eq("id", idParsed.data.adminId)
    .eq("role", "admin");

  if (error) return { ok: false, error: "Gagal menyimpan email admin." };

  revalidateAdminPages();
  return { ok: true, data: undefined };
}

/**
 * Hapus akun admin secara permanen. Hanya owner. Penghapusan Auth user ikut
 * menghapus profil admin (cascade).
 */
export async function deleteAdminAction(input: {
  adminId: string;
}): Promise<AdminAccountActionResult> {
  const denied = await guardOwner();
  if (denied) return denied;

  const parsed = adminIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Data tidak valid." };

  const admin = createAdminClient();
  const target = await admin
    .from("profiles")
    .select("id")
    .eq("id", parsed.data.adminId)
    .eq("role", "admin")
    .maybeSingle();

  if (!target.data) return { ok: false, error: "Admin tidak ditemukan." };

  const deleted = await admin.auth.admin.deleteUser(parsed.data.adminId);
  if (deleted.error) {
    return { ok: false, error: "Gagal menghapus admin." };
  }

  revalidateAdminPages();
  return { ok: true, data: undefined };
}

"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionProfile, isManagerRole } from "@/lib/auth";
import {
  createStudentSchema,
  resetStudentPasswordSchema,
  studentIdSchema,
  toggleStudentSchema,
  updateStudentSchema,
} from "@/lib/validation/students";

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

async function guardManager(): Promise<{ ok: false; error: string } | null> {
  const session = await getSessionProfile();
  if (
    !session ||
    !isManagerRole(session.profile.role) ||
    !session.profile.is_active
  ) {
    return { ok: false, error: "Akses ditolak." };
  }
  return null;
}

function emailFor(username: string): string {
  const domain =
    process.env.STUDENT_EMAIL_DOMAIN ?? "students.brightmandarin.local";
  return `${username}@${domain}`;
}

export async function createStudentAction(input: {
  fullName: string;
  username: string;
  password: string;
}): Promise<ActionResult<{ username: string; password: string }>> {
  const denied = await guardManager();
  if (denied) return denied;

  const parsed = createStudentSchema.safeParse(input);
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
    role: "student",
    is_active: true,
  });

  if (profile.error) {
    await admin.auth.admin.deleteUser(created.data.user.id);
    return { ok: false, error: "Gagal menyimpan profil murid. Coba lagi." };
  }

  revalidatePath("/admin/students");
  return {
    ok: true,
    data: {
      username: parsed.data.username,
      password: parsed.data.password,
    },
  };
}

export async function updateStudentNameAction(input: {
  studentId: string;
  fullName: string;
}): Promise<ActionResult> {
  const denied = await guardManager();
  if (denied) return denied;

  const parsed = updateStudentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("profiles")
    .update({ full_name: parsed.data.fullName })
    .eq("id", parsed.data.studentId)
    .eq("role", "student");

  if (error) return { ok: false, error: "Gagal menyimpan perubahan." };

  revalidatePath("/admin/students");
  return { ok: true, data: undefined };
}

export async function resetStudentPasswordAction(input: {
  studentId: string;
  password: string;
}): Promise<ActionResult> {
  const denied = await guardManager();
  if (denied) return denied;

  const parsed = resetStudentPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Data tidak valid.",
    };
  }

  const admin = createAdminClient();
  const target = await admin
    .from("profiles")
    .select("id")
    .eq("id", parsed.data.studentId)
    .eq("role", "student")
    .maybeSingle();

  if (!target.data) return { ok: false, error: "Murid tidak ditemukan." };

  const updated = await admin.auth.admin.updateUserById(parsed.data.studentId, {
    password: parsed.data.password,
  });

  if (updated.error) return { ok: false, error: "Gagal mereset password." };

  return { ok: true, data: undefined };
}

export async function toggleStudentActiveAction(input: {
  studentId: string;
  isActive: boolean;
}): Promise<ActionResult> {
  const denied = await guardManager();
  if (denied) return denied;

  const parsed = toggleStudentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Data tidak valid." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("profiles")
    .update({ is_active: parsed.data.isActive })
    .eq("id", parsed.data.studentId)
    .eq("role", "student");

  if (error) return { ok: false, error: "Gagal mengubah status murid." };

  revalidatePath("/admin/students");
  return { ok: true, data: undefined };
}

export async function deleteStudentAction(input: {
  studentId: string;
}): Promise<ActionResult> {
  const denied = await guardManager();
  if (denied) return denied;

  const parsed = studentIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Data tidak valid." };

  const admin = createAdminClient();

  const attempts = await admin
    .from("attempts")
    .select("id", { count: "exact", head: true })
    .eq("student_id", parsed.data.studentId);

  if ((attempts.count ?? 0) > 0) {
    return {
      ok: false,
      error:
        "Murid punya riwayat hasil dan tidak dapat dihapus. Nonaktifkan akunnya sebagai gantinya.",
    };
  }

  const deleted = await admin.auth.admin.deleteUser(parsed.data.studentId);
  if (deleted.error) {
    return { ok: false, error: "Gagal menghapus murid." };
  }

  revalidatePath("/admin/students");
  return { ok: true, data: undefined };
}

export async function updateStudentAvatarAction(
  studentId: string,
  formData: FormData,
): Promise<ActionResult<{ avatarPath: string }>> {
  const session = await getSessionProfile();
  if (!session || !session.profile.is_active) {
    return { ok: false, error: "Akses ditolak." };
  }

  const isManager = isManagerRole(session.profile.role);
  const admin = createAdminClient();

  if (!isManager) {
    if (session.profile.role !== "teacher") {
      return { ok: false, error: "Hanya Owner dan Guru yang dapat mengubah foto murid." };
    }
    const assignment = await admin
      .from("teacher_students")
      .select("id")
      .eq("teacher_id", session.profile.id)
      .eq("student_id", studentId)
      .is("ended_at", null)
      .maybeSingle();

    if (!assignment.data) {
      return { ok: false, error: "Anda tidak mengampu murid ini." };
    }
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size < 1) {
    return { ok: false, error: "File foto tidak ditemukan." };
  }

  const mime = file.type;
  const ext = mime === "image/webp" ? "webp" : mime === "image/png" ? "png" : "jpg";
  const { randomUUID } = await import("node:crypto");
  const avatarPath = `avatars/${randomUUID()}.${ext}`;

  const target = await admin
    .from("profiles")
    .select("avatar_path")
    .eq("id", studentId)
    .eq("role", "student")
    .maybeSingle();

  if (!target.data) {
    return { ok: false, error: "Murid tidak ditemukan." };
  }

  const { STORAGE_BUCKET } = await import("@/lib/storage-constants");
  if (target.data.avatar_path?.startsWith("avatars/")) {
    await admin.storage.from(STORAGE_BUCKET).remove([target.data.avatar_path]);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const uploaded = await admin.storage.from(STORAGE_BUCKET).upload(avatarPath, buffer, {
    contentType: mime,
    upsert: false,
  });

  if (uploaded.error) {
    return { ok: false, error: "Gagal menyimpan foto murid ke storage." };
  }

  await admin.from("profiles").update({ avatar_path: avatarPath }).eq("id", studentId);

  revalidatePath("/admin/students");
  revalidatePath("/admin/monitoring");
  return { ok: true, data: { avatarPath } };
}

export async function removeStudentAvatarAction(
  studentId: string,
): Promise<ActionResult> {
  const session = await getSessionProfile();
  if (!session || !session.profile.is_active) {
    return { ok: false, error: "Akses ditolak." };
  }

  const isManager = isManagerRole(session.profile.role);
  const admin = createAdminClient();

  if (!isManager) {
    if (session.profile.role !== "teacher") {
      return { ok: false, error: "Akses ditolak." };
    }
    const assignment = await admin
      .from("teacher_students")
      .select("id")
      .eq("teacher_id", session.profile.id)
      .eq("student_id", studentId)
      .is("ended_at", null)
      .maybeSingle();

    if (!assignment.data) {
      return { ok: false, error: "Anda tidak mengampu murid ini." };
    }
  }

  const target = await admin
    .from("profiles")
    .select("avatar_path")
    .eq("id", studentId)
    .eq("role", "student")
    .maybeSingle();

  if (target.data?.avatar_path?.startsWith("avatars/")) {
    const { STORAGE_BUCKET } = await import("@/lib/storage-constants");
    await admin.storage.from(STORAGE_BUCKET).remove([target.data.avatar_path]);
  }

  await admin.from("profiles").update({ avatar_path: null }).eq("id", studentId);

  revalidatePath("/admin/students");
  revalidatePath("/admin/monitoring");
  return { ok: true, data: undefined };
}

import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/database.types";

export type Profile = Tables<"profiles">;
export type ProfileRole = Profile["role"];

/** Hanya owner yang boleh menulis soal, kunci, media, dan materi. */
export function isOwnerRole(role: ProfileRole): boolean {
  return role === "owner";
}

/** Owner dan admin mengelola tes, pengguna, penugasan, dan hasil. */
export function isManagerRole(role: ProfileRole): boolean {
  return role === "owner" || role === "admin";
}

export function isStaffRole(role: ProfileRole): boolean {
  return isManagerRole(role) || role === "teacher";
}

export function staffHome(role: ProfileRole): string {
  return isStaffRole(role) ? "/admin" : "/tests";
}

export const getSessionProfile = cache(async () => {
  const supabase = await createClient();
  // getClaims() memverifikasi JWT secara lokal saat project memakai signing
  // key asimetris, sehingga tidak perlu round-trip ke Auth pada setiap request.
  // Jika masih memakai JWT simetris, Supabase otomatis memverifikasi ke server.
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;

  if (error || !userId) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (!profile || !profile.is_active) return null;

  return { userId, profile };
});

export async function requireOwner(): Promise<Profile> {
  const session = await getSessionProfile();
  if (!session) redirect("/login");
  if (!isOwnerRole(session.profile.role)) redirect("/admin");
  return session.profile;
}

export async function requireManager(): Promise<Profile> {
  const session = await getSessionProfile();
  if (!session) redirect("/login");
  if (!isManagerRole(session.profile.role)) redirect("/admin");
  return session.profile;
}

/**
 * Owner, admin, dan guru sama-sama memakai area /admin. Isolasi data dilakukan
 * oleh RLS; halaman yang hanya untuk owner memakai requireOwner().
 */
export async function requireStaff(): Promise<Profile> {
  const session = await getSessionProfile();
  if (!session) redirect("/login");
  if (!isStaffRole(session.profile.role)) redirect("/tests");
  return session.profile;
}

/** Nama lama dipertahankan untuk halaman manajemen (owner + admin). */
export async function requireAdmin(): Promise<Profile> {
  return requireManager();
}

export async function requireStudent(): Promise<Profile> {
  const session = await getSessionProfile();
  if (!session) redirect("/login");
  if (session.profile.role !== "student") redirect("/admin");
  return session.profile;
}

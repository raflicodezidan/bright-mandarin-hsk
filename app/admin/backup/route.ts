import { NextResponse } from "next/server";
import { getSessionProfile, isOwnerRole } from "@/lib/auth";

// Arsip disusun dari database dan storage saat diminta; jangan di-cache.
export const dynamic = "force-dynamic";

/**
 * Unduhan backup seluruh bank soal (khusus owner): ZIP berisi backup.json,
 * manifest.json, dan folder media/.
 */
export async function GET() {
  const session = await getSessionProfile();
  if (
    !session ||
    !isOwnerRole(session.profile.role) ||
    !session.profile.is_active
  ) {
    return NextResponse.json(
      { error: "Akses ditolak." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const { buildQuestionBankBackup } = await import("@/lib/backup");
    const backup = await buildQuestionBankBackup();
    return new Response(backup.blob, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${backup.fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[backup] gagal menyusun arsip", error);
    return NextResponse.json(
      { error: "Gagal menyusun backup. Coba lagi." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

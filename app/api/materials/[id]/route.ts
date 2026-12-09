import { NextResponse, type NextRequest } from "next/server";
import { getSessionProfile, isStaffRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { MATERIALS_BUCKET } from "@/lib/storage-constants";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "private, no-store",
  "Content-Disposition": "inline",
  "X-Content-Type-Options": "nosniff",
};

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

/**
 * Menyalurkan PDF materi hanya ke staf yang sudah masuk. Bucket tetap privat;
 * guru membuka dokumen di dalam aplikasi tanpa tautan unduhan langsung.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSessionProfile();
  if (!session || !isStaffRole(session.profile.role)) {
    return fail("Akses ditolak.", 403);
  }

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return fail("Materi tidak valid.", 400);
  }

  const admin = createAdminClient();
  const material = await admin
    .from("materials")
    .select("storage_path, file_name")
    .eq("id", id)
    .maybeSingle();

  if (!material.data) {
    return fail("Materi tidak ditemukan.", 404);
  }

  const file = await admin.storage
    .from(MATERIALS_BUCKET)
    .download(material.data.storage_path);

  if (file.error || !file.data) {
    return fail("Gagal memuat materi.", 500);
  }

  const bytes = new Uint8Array(await file.data.arrayBuffer());

  return new Response(bytes, {
    status: 200,
    headers: {
      ...NO_STORE,
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.byteLength),
    },
  });
}

import { NextResponse, type NextRequest } from "next/server";
import { getSessionProfile, isStaffRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getSignedMediaUrl } from "@/lib/media/signed-url-cache";

// Hanya path yang dibuat server (upload/duplikat): audio/images UUID, avatars UUID, atau PDF
// yang terikat ke UUID tes.
// Mencegah path traversal dan manipulasi filter PostgREST lewat parameter.
const MEDIA_PATH = /^(audio|images|avatars)\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$|^pdfs\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/i;

const NO_STORE = { "Cache-Control": "no-store" };

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

async function redirectToSignedUrl(path: string, errorMessage: string) {
  const signedUrl = await getSignedMediaUrl(path);

  if (!signedUrl) {
    return fail(errorMessage, 500);
  }

  return NextResponse.redirect(signedUrl, {
    status: 302,
    headers: NO_STORE,
  });
}

export async function GET(request: NextRequest) {
  const session = await getSessionProfile();
  if (!session) {
    return fail("Akses ditolak.", 401);
  }

  const path = request.nextUrl.searchParams.get("path");
  if (!path || !MEDIA_PATH.test(path)) {
    return fail("Parameter tidak valid.", 400);
  }

  const supabase = await createClient();
  const staff = isStaffRole(session.profile.role);
  const isPdf = path.startsWith("pdfs/");
  const isAvatar = path.startsWith("avatars/");

  if (isAvatar) {
    // Semua user terautentikasi boleh membaca avatar profil.
    return redirectToSignedUrl(path, "Gagal memuat avatar.");
  }

  if (isPdf) {
    const pdfTestId = path.split("/")[1];
    const pdfTest = await supabase
      .from("tests")
      .select("id, pdf_path, student_pdf_path")
      .eq("id", pdfTestId)
      .maybeSingle();

    if (!pdfTest.data) {
      return fail("Media tidak ditemukan.", 404);
    }

    if (staff) {
      // RLS tes sudah membatasi guru ke tes miliknya/ditugaskan. Staf boleh
      // membuka PDF guru untuk pratinjau tanpa membuat pengerjaan.
      const allowed =
        pdfTest.data.pdf_path === path ||
        pdfTest.data.student_pdf_path === path;
      if (!allowed) {
        return fail("Akses ditolak.", 403);
      }
    } else {
      // Murid hanya boleh membaca salinan PDF yang bersih, dan hanya selama
      // pengerjaan aktif. PDF guru yang memuat kunci tidak pernah dikirim.
      if (pdfTest.data.student_pdf_path !== path) {
        return fail("Akses ditolak.", 403);
      }
      const active = await supabase.rpc("has_active_attempt", {
        p_test_id: pdfTestId,
      });
      if (active.data !== true) {
        return fail("Akses ditolak.", 403);
      }
    }

    return redirectToSignedUrl(path, "Gagal memuat media.");
  }

  // Media soal. RLS pertanyaan sudah memastikan murid hanya bisa membaca soal
  // saat attempt-nya aktif, jadi tidak perlu RPC has_active_attempt tambahan.
  const question = await supabase
    .from("questions")
    .select("test_id")
    .or(`image_path.eq.${path},audio_path.eq.${path}`)
    .maybeSingle();

  if (question.data) {
    return redirectToSignedUrl(path, "Gagal memuat media.");
  }

  // Gambar opsi. RLS opsi memakai has_active_attempt_for_question(), jadi baris
  // yang lolos sudah berarti attempt murid aktif.
  const option = await supabase
    .from("question_options")
    .select("question_id")
    .eq("image_path", path)
    .maybeSingle();

  if (option.data) {
    return redirectToSignedUrl(path, "Gagal memuat media.");
  }

  // Audio Listening bersama milik tes. Tes yang berstatus open terlihat murid
  // walau belum mulai, jadi akses audio tetap diperiksa eksplisit.
  const shared = await supabase
    .from("tests")
    .select("id")
    .eq("listening_audio_path", path)
    .maybeSingle();

  if (!shared.data) {
    return fail("Media tidak ditemukan.", 404);
  }

  if (!staff) {
    const active = await supabase.rpc("has_active_attempt", {
      p_test_id: shared.data.id,
    });
    if (active.data !== true) {
      return fail("Akses ditolak.", 403);
    }
  }

  return redirectToSignedUrl(path, "Gagal memuat media.");
}

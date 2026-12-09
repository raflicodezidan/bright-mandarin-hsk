import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { retryPendingResultEmails } from "@/lib/result-email";

// Cron harus selalu dijalankan, bukan di-cache saat build.
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const KEEPALIVE_TIMEOUT_MS = 10_000;

function json(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function isAuthorized(request: NextRequest, secret: string) {
  const header = request.headers.get("authorization");
  const prefix = "Bearer ";

  if (!header?.startsWith(prefix)) {
    return false;
  }

  const received = Buffer.from(header.slice(prefix.length));
  const expected = Buffer.from(secret);

  return (
    received.length === expected.length && timingSafeEqual(received, expected)
  );
}

/**
 * Keepalive untuk mencegah Supabase Free dianggap tidak aktif.
 * Dipanggil Vercel Cron sekali sehari dengan header
 * `Authorization: Bearer <CRON_SECRET>`.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;

  // Gagal tertutup: tanpa secret, endpoint tidak boleh bisa dipanggil siapa pun.
  if (!cronSecret) {
    return json(
      { ok: false, error: "Konfigurasi server belum lengkap." },
      500,
    );
  }

  if (!isAuthorized(request, cronSecret)) {
    return json({ ok: false, error: "Akses ditolak." }, 401);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !anonKey) {
    return json(
      { ok: false, error: "Konfigurasi Supabase belum lengkap." },
      500,
    );
  }

  const endpoint = new URL("/rest/v1/tests", supabaseUrl);
  endpoint.searchParams.set("select", "id");
  endpoint.searchParams.set("limit", "1");

  try {
    const response = await fetch(endpoint, {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(KEEPALIVE_TIMEOUT_MS),
    });

    // RLS membuat hasil query anon kosong. Yang penting query tetap dieksekusi
    // Postgres sehingga aktivitas database Supabase tercatat.
    await response.arrayBuffer();

    if (!response.ok) {
      return json(
        { ok: false, error: "Supabase tidak merespons dengan benar." },
        502,
      );
    }

    // Kesempatan kedua untuk email hasil yang sempat gagal (mis. SMTP down).
    let emails: Awaited<ReturnType<typeof retryPendingResultEmails>> | null = null;
    try {
      emails = await retryPendingResultEmails();
    } catch (error) {
      console.error("[keepalive] retry email gagal", error);
    }

    return json(
      { ok: true, checkedAt: new Date().toISOString(), emails },
      200,
    );
  } catch {
    return json(
      { ok: false, error: "Supabase tidak dapat dihubungi." },
      502,
    );
  }
}

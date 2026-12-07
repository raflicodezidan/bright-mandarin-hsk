import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

const BUCKET = "question-media";
const SIGNED_URL_TTL_SECONDS = 10 * 60;
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 500;

type CacheEntry = {
  url: string;
  expiresAt: number;
};

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<string | null>>();

function prune(now: number) {
  if (cache.size <= MAX_ENTRIES) return;
  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now) cache.delete(key);
  }
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/**
 * Membuat (atau memakai ulang) signed URL untuk media privat.
 *
 * Otorisasi tetap dilakukan pemanggil pada setiap request. Cache hanya
 * menghindari panggilan Storage API berulang untuk path yang sama; URL tetap
 * kedaluwarsa dalam 10 menit dan tidak pernah dikirim ke pengguna yang tidak
 * lolos pemeriksaan akses.
 */
export async function getSignedMediaUrl(path: string): Promise<string | null> {
  const now = Date.now();
  const cached = cache.get(path);
  if (cached && cached.expiresAt > now) return cached.url;

  const pending = inFlight.get(path);
  if (pending) return pending;

  const request = (async () => {
    const admin = createAdminClient();
    const signed = await admin.storage
      .from(BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

    if (signed.error || !signed.data?.signedUrl) return null;

    cache.set(path, {
      url: signed.data.signedUrl,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    prune(Date.now());
    return signed.data.signedUrl;
  })().finally(() => {
    inFlight.delete(path);
  });

  inFlight.set(path, request);
  return request;
}

export const MAX_SEARCH_LENGTH = 80;

/**
 * Membersihkan input pencarian sebelum dipakai sebagai pola PostgREST.
 *
 * Hanya huruf, angka, spasi, titik, apostrof, dan tanda hubung yang diizinkan.
 * Karakter sintaks filter (`,` `(` `)` `\`) dan wildcard (`%` `_` `*`) dibuang
 * agar input pengguna tidak dapat mengubah struktur query atau memicu scan
 * tabel yang sangat lebar.
 */
export function sanitizeSearchTerm(
  raw: string | null | undefined,
  maxLength = MAX_SEARCH_LENGTH,
): string | null {
  if (!raw) return null;

  const cleaned = raw
    .replace(/[^\p{L}\p{N}\s.'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
    .trim();

  return cleaned.length > 0 ? cleaned : null;
}

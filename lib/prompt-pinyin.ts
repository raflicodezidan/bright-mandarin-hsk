export type PromptSegment =
  | { type: "text"; text: string }
  | { type: "ruby"; word: string; pinyin: string };

const RUBY_PATTERN = /([^\s|]+)\|([^|\n]+)\|/g;

/**
 * Mengurai markup pinyin pada teks soal. Format: `kata|pinyin|`
 * (contoh: `学|xué|`). Bagian teks lain dibiarkan apa adanya; tanda `|`
 * yang tidak berpasangan diperlakukan sebagai teks biasa.
 */
export function parsePinyinMarkup(text: string): PromptSegment[] {
  const segments: PromptSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(RUBY_PATTERN)) {
    const start = match.index;
    if (start > lastIndex) {
      segments.push({ type: "text", text: text.slice(lastIndex, start) });
    }
    segments.push({ type: "ruby", word: match[1], pinyin: match[2] });
    lastIndex = start + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: "text", text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: "text", text }];
}

/** Membuang markup pinyin, menyisakan kata Hanzinya (untuk teks polos/PDF). */
export function stripPinyinMarkup(text: string): string {
  return text.replace(RUBY_PATTERN, "$1");
}

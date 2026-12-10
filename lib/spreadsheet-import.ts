export type ImportSection = "listening" | "reading";

export type ImportedDraft =
  | {
      kind: "multiple_choice";
      section: ImportSection;
      prompt: string;
      options: { label: string; text: string }[];
      correctLabel: string;
    }
  | {
      kind: "hanzi_blank";
      prompt: string;
      choices: { label: string; text: string }[];
      correctLabel: string;
    }
  | {
      kind: "matching";
      prompt: string;
      leftItems: { id: string; text: string }[];
      rightItems: { id: string; text: string }[];
      matches: Record<string, string>;
    }
  | {
      kind: "rearrange_sentence";
      section: ImportSection;
      prompt: string;
      tokens: { id: string; text: string }[];
      order: string[];
    }
  | {
      kind: "writing";
      section: ImportSection;
      prompt: string;
      maxChars: number;
    };

export type ImportParseResult = {
  drafts: ImportedDraft[];
  errors: string[];
};

const HEADER_ALIASES: Record<string, string> = {
  bagian: "section",
  section: "section",
  seksi: "section",
  tipe: "type",
  type: "type",
  jenis: "type",
  soal: "prompt",
  prompt: "prompt",
  teks: "prompt",
  pertanyaan: "prompt",
  pilihan: "options",
  opsi: "options",
  options: "options",
  pilihan_jawaban: "options",
  kunci: "key",
  kunci_jawaban: "key",
  answer: "key",
  correct: "key",
  pasangan: "pairs",
  matches: "pairs",
  maks_karakter: "maxChars",
  maxchars: "maxChars",
  max_characters: "maxChars",
};

const TYPE_ALIASES: Record<string, ImportedDraft["kind"]> = {
  "": "multiple_choice",
  mc: "multiple_choice",
  pilihan_ganda: "multiple_choice",
  "pilihan ganda": "multiple_choice",
  multiple_choice: "multiple_choice",
  hanzi: "hanzi_blank",
  hanzi_blank: "hanzi_blank",
  isian_hanzi: "hanzi_blank",
  "isian hanzi": "hanzi_blank",
  isian: "hanzi_blank",
  matching: "matching",
  memasangkan: "matching",
  pasangan: "matching",
  susun_kalimat: "rearrange_sentence",
  "susun kalimat": "rearrange_sentence",
  rearrange: "rearrange_sentence",
  rearrange_sentence: "rearrange_sentence",
  karangan: "writing",
  writing: "writing",
  essay: "writing",
  esai: "writing",
};

function normalizeCell(value: unknown): string {
  return String(value ?? "").trim();
}

function normalizeSection(value: string): ImportSection {
  const v = value.trim().toLowerCase();
  if (v === "listening" || v === "mendengarkan" || v === "dengar") {
    return "listening";
  }
  return "reading";
}

function splitList(value: string): string[] {
  const byNewline = value.includes("\n");
  const parts = byNewline ? value.split(/\r?\n/) : value.split("|");
  return parts
    .map((part) => part.trim().replace(/^[A-Fa-f]\s*[.)]\s*/, ""))
    .filter((part) => part.length > 0);
}

function resolveCorrectIndex(
  items: { text: string }[],
  key: string,
): number {
  const trimmed = key.trim();
  if (/^[A-Fa-f]$/.test(trimmed)) {
    const idx = trimmed.toUpperCase().charCodeAt(0) - 65;
    return idx >= 0 && idx < items.length ? idx : -1;
  }
  if (/^\d+$/.test(trimmed)) {
    const idx = Number(trimmed) - 1;
    return idx >= 0 && idx < items.length ? idx : -1;
  }
  const lowered = trimmed.toLowerCase();
  return items.findIndex((item) => item.text.toLowerCase() === lowered);
}

function labelForIndex(index: number): string {
  return String.fromCharCode(65 + index);
}

/**
 * Mengurai baris spreadsheet (array baris, baris pertama = nama kolom)
 * menjadi draf soal. Kolom yang dikenali: bagian, tipe, soal, pilihan,
 * kunci, pasangan, maks_karakter (ada banyak alias Indonesia/Inggris).
 */
export function parseSpreadsheetRows(
  rows: unknown[][],
): ImportParseResult {
  const drafts: ImportedDraft[] = [];
  const errors: string[] = [];

  if (rows.length === 0) {
    return { drafts, errors: ["File kosong."] };
  }

  const headerRow = rows[0].map((cell) =>
    normalizeCell(cell).toLowerCase().replace(/\s+/g, "_"),
  );
  const columnIndex = new Map<string, number>();
  headerRow.forEach((name, index) => {
    const canonical = HEADER_ALIASES[name];
    if (canonical && !columnIndex.has(canonical)) {
      columnIndex.set(canonical, index);
    }
  });

  if (!columnIndex.has("prompt")) {
    return {
      drafts,
      errors: [
        "Baris pertama harus berisi nama kolom, termasuk kolom soal/prompt.",
      ],
    };
  }

  const cell = (row: unknown[], key: string): string => {
    const index = columnIndex.get(key);
    return index === undefined ? "" : normalizeCell(row[index]);
  };

  rows.slice(1).forEach((row, rowOffset) => {
    const rowNumber = rowOffset + 2;
    const promptRaw = cell(row, "prompt");
    const typeRaw = cell(row, "type").toLowerCase();
    const kind = TYPE_ALIASES[typeRaw] ?? "multiple_choice";
    const section = normalizeSection(cell(row, "section"));
    const optionsRaw = cell(row, "options");
    const keyRaw = cell(row, "key");
    const pairsRaw = cell(row, "pairs") || keyRaw;

    const fail = (message: string) => {
      errors.push(`Baris ${rowNumber}: ${message}`);
    };

    if (!promptRaw) {
      fail("kolom soal kosong.");
      return;
    }

    if (kind === "multiple_choice") {
      const texts = splitList(optionsRaw);
      if (texts.length < 2 || texts.length > 5) {
        fail("pilihan ganda perlu 2 sampai 5 opsi pada kolom pilihan.");
        return;
      }
      const options = texts.map((text, index) => ({
        label: labelForIndex(index),
        text,
      }));
      const correctIndex = resolveCorrectIndex(options, keyRaw);
      if (correctIndex < 0) {
        fail("kunci jawaban tidak cocok dengan opsi (isi huruf, nomor, atau teks opsi).");
        return;
      }
      drafts.push({
        kind,
        section,
        prompt: promptRaw,
        options,
        correctLabel: options[correctIndex].label,
      });
      return;
    }

    if (kind === "hanzi_blank") {
      const prompt = promptRaw.includes("{{blank}}")
        ? promptRaw
        : promptRaw.replace(/_{2,}/g, "{{blank}}");
      if (!prompt.includes("{{blank}}")) {
        fail("soal isian perlu penanda {{blank}} atau garis bawah ____.");
        return;
      }
      const texts = splitList(optionsRaw);
      if (texts.length < 2 || texts.length > 6) {
        fail("isian Hanzi perlu 2 sampai 6 pilihan pada kolom pilihan.");
        return;
      }
      const choices = texts.map((text, index) => ({
        label: labelForIndex(index),
        text,
      }));
      const correctIndex = resolveCorrectIndex(choices, keyRaw);
      if (correctIndex < 0) {
        fail("kunci jawaban isian tidak cocok dengan pilihan.");
        return;
      }
      drafts.push({
        kind,
        prompt,
        choices,
        correctLabel: choices[correctIndex].label,
      });
      return;
    }

    if (kind === "matching") {
      const pairTexts = pairsRaw
        .split(";")
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      const leftItems: { id: string; text: string }[] = [];
      const rightItems: { id: string; text: string }[] = [];
      const matches: Record<string, string> = {};
      const leftByText = new Map<string, string>();
      const rightByText = new Map<string, string>();

      for (const pairText of pairTexts) {
        const separator = pairText.includes("=")
          ? "="
          : pairText.includes("→")
            ? "→"
            : null;
        if (!separator) {
          fail(`format pasangan tidak dikenal: "${pairText}" (pakai kiri=kanan).`);
          return;
        }
        const [leftRaw = "", rightRaw = ""] = pairText
          .split(separator)
          .map((part) => part.trim());
        if (!leftRaw || !rightRaw) {
          fail(`pasangan tidak lengkap: "${pairText}".`);
          return;
        }
        let leftId = leftByText.get(leftRaw);
        if (!leftId) {
          leftId = `l${leftItems.length + 1}`;
          leftByText.set(leftRaw, leftId);
          leftItems.push({ id: leftId, text: leftRaw });
        }
        let rightId = rightByText.get(rightRaw);
        if (!rightId) {
          rightId = `r${rightItems.length + 1}`;
          rightByText.set(rightRaw, rightId);
          rightItems.push({ id: rightId, text: rightRaw });
        }
        matches[leftId] = rightId;
      }

      if (leftItems.length < 2 || rightItems.length < 2) {
        fail("matching perlu minimal 2 pasangan pada kolom pasangan.");
        return;
      }
      if (Object.keys(matches).length !== leftItems.length) {
        fail("setiap item kiri harus punya satu pasangan.");
        return;
      }
      drafts.push({ kind, prompt: promptRaw, leftItems, rightItems, matches });
      return;
    }

    if (kind === "rearrange_sentence") {
      const texts = splitList(optionsRaw);
      if (texts.length < 2 || texts.length > 30) {
        fail("susun kalimat perlu 2 sampai 30 potongan pada kolom pilihan.");
        return;
      }
      const tokens = texts.map((text, index) => ({
        id: `t${index + 1}`,
        text,
      }));
      const keyTexts = keyRaw ? splitList(keyRaw) : [];
      const order: string[] = [];
      if (keyTexts.length > 0) {
        const pools = new Map<string, string[]>();
        for (const token of tokens) {
          const pool = pools.get(token.text) ?? [];
          pool.push(token.id);
          pools.set(token.text, pool);
        }
        for (const keyText of keyTexts) {
          const pool = pools.get(keyText);
          const nextId = pool?.shift();
          if (!nextId) {
            fail(`kunci susun kalimat tidak cocok: "${keyText}".`);
            return;
          }
          order.push(nextId);
        }
        if (order.length !== tokens.length) {
          fail("kunci susun kalimat harus memakai semua potongan tepat satu kali.");
          return;
        }
      } else {
        order.push(...tokens.map((token) => token.id));
      }
      drafts.push({
        kind,
        section,
        prompt: promptRaw,
        tokens,
        order,
      });
      return;
    }

    // writing
    const maxCharsRaw = Number(cell(row, "maxChars"));
    const maxChars =
      Number.isInteger(maxCharsRaw) && maxCharsRaw >= 50 && maxCharsRaw <= 5000
        ? maxCharsRaw
        : 1000;
    drafts.push({ kind, section, prompt: promptRaw, maxChars });
  });

  return { drafts, errors };
}

const WORD_QUESTION = /^\s*\d{1,3}\s*[.)]\s*(.+)$/;
const WORD_OPTION = /^\s*([A-Ea-e])\s*[.)]\s*(.+)$/;
const WORD_KEY = /^\s*kunci\s*(?:jawaban)?\s*[:\-]?\s*([A-Ea-e])\b/i;

/**
 * Mengurai teks dokumen Word menjadi draf pilihan ganda. Pola yang didukung:
 * soal diawali nomor (`1. ...`), opsi `A. ...` s.d. `E. ...`, dan kunci dari
 * baris `Kunci: B` atau tanda centang (✓) di akhir teks opsi.
 */
export function parseWordText(
  text: string,
  section: ImportSection,
): ImportParseResult {
  const drafts: ImportedDraft[] = [];
  const errors: string[] = [];

  type WordDraft = {
    prompt: string;
    options: { label: string; text: string }[];
    correctLabel: string;
  };
  let current: WordDraft | null = null;
  let position = 0;

  function finish() {
    if (!current) return;
    position += 1;
    const draft = current;
    current = null;
    if (!draft.prompt.trim()) {
      errors.push(`Soal Word ke-${position}: teks soal kosong.`);
      return;
    }
    if (draft.options.length < 2) {
      errors.push(`Soal Word ke-${position}: opsi kurang dari 2.`);
      return;
    }
    if (!draft.correctLabel) {
      errors.push(
        `Soal Word ke-${position}: kunci belum ada (tambahkan baris "Kunci: B" atau tanda ✓ pada opsi).`,
      );
      return;
    }
    drafts.push({
      kind: "multiple_choice",
      section,
      prompt: draft.prompt.trim(),
      options: draft.options,
      correctLabel: draft.correctLabel,
    });
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const questionMatch = WORD_QUESTION.exec(line);
    if (questionMatch) {
      finish();
      current = { prompt: questionMatch[1], options: [], correctLabel: "" };
      continue;
    }
    if (!current) continue;

    const keyMatch = WORD_KEY.exec(line);
    if (keyMatch) {
      current.correctLabel = keyMatch[1].toUpperCase();
      continue;
    }

    const optionMatch = WORD_OPTION.exec(line);
    if (optionMatch) {
      let optionText = optionMatch[2].trim();
      if (optionText.endsWith("✓") || optionText.endsWith("✔")) {
        current.correctLabel = optionMatch[1].toUpperCase();
        optionText = optionText.replace(/[✓✔]\s*$/, "").trim();
      }
      current.options.push({
        label: optionMatch[1].toUpperCase(),
        text: optionText,
      });
      continue;
    }

    if (current.options.length === 0) {
      current.prompt = `${current.prompt} ${line}`;
    } else {
      const last = current.options[current.options.length - 1];
      last.text = `${last.text} ${line}`;
    }
  }
  finish();

  if (drafts.length === 0 && errors.length === 0) {
    errors.push(
      "Tidak ditemukan soal pada dokumen. Pakai pola nomor soal dan opsi A. sampai E.",
    );
  }
  return { drafts, errors };
}

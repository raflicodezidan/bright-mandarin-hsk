"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  parseSpreadsheetRows,
  parseWordText,
  type ImportedDraft,
  type ImportSection,
} from "@/lib/spreadsheet-import";
import {
  saveImportedInteractiveQuestionAction,
  saveInteractiveQuestionAction,
  saveQuestionAction,
} from "@/app/admin/tests/actions";

const KIND_LABEL: Record<ImportedDraft["kind"], string> = {
  multiple_choice: "Pilihan ganda",
  hanzi_blank: "Isian Hanzi",
  matching: "Matching",
  rearrange_sentence: "Susun kalimat",
  writing: "Karangan",
};

function draftSummary(draft: ImportedDraft): string {
  switch (draft.kind) {
    case "multiple_choice":
      return `${draft.options.length} opsi · kunci ${draft.correctLabel}`;
    case "hanzi_blank":
      return `${draft.choices.length} pilihan · kunci ${draft.correctLabel}`;
    case "matching":
      return `${draft.leftItems.length} pasangan`;
    case "rearrange_sentence":
      return `${draft.tokens.length} potongan`;
    case "writing":
      return `maks. ${draft.maxChars} karakter`;
  }
}

export function SpreadsheetImporter({
  testId,
  disabled = false,
}: {
  testId: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [wordSection, setWordSection] =
    React.useState<ImportSection>("reading");
  const [fileName, setFileName] = React.useState("");
  const [drafts, setDrafts] = React.useState<ImportedDraft[]>([]);
  const [errors, setErrors] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [progress, setProgress] = React.useState<string | null>(null);
  const [summary, setSummary] = React.useState<string[] | null>(null);

  function reset() {
    setFileName("");
    setDrafts([]);
    setErrors([]);
    setProgress(null);
    setSummary(null);
  }

  function close() {
    if (saving) return;
    setOpen(false);
    reset();
  }

  async function handleFile(file: File | null) {
    reset();
    if (!file) return;
    setFileName(file.name);
    const lowerName = file.name.toLowerCase();

    try {
      if (lowerName.endsWith(".docx")) {
        const mammoth = (await import("mammoth")).default;
        const result = await mammoth.extractRawText({
          arrayBuffer: await file.arrayBuffer(),
        });
        const parsed = parseWordText(result.value, wordSection);
        setDrafts(parsed.drafts);
        setErrors(parsed.errors);
      } else if (
        lowerName.endsWith(".xlsx") ||
        lowerName.endsWith(".xls") ||
        lowerName.endsWith(".csv")
      ) {
        const XLSX = await import("xlsx");
        const workbook = XLSX.read(await file.arrayBuffer(), {
          type: "array",
        });
        const sheetName = workbook.SheetNames[0];
        if (!sheetName) {
          setErrors(["File tidak memiliki lembar kerja."]);
          return;
        }
        const sheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          defval: "",
        });
        const parsed = parseSpreadsheetRows(rows);
        setDrafts(parsed.drafts);
        setErrors(parsed.errors);
      } else {
        setErrors([
          "Format file tidak didukung. Gunakan .xlsx, .csv, atau .docx.",
        ]);
      }
    } catch {
      setErrors(["Gagal membaca file. Pastikan file tidak rusak, lalu coba lagi."]);
    }
  }

  async function saveDraft(draft: ImportedDraft) {
    if (draft.kind === "multiple_choice") {
      const payload = new FormData();
      payload.set("testId", testId);
      payload.set("questionId", "new");
      payload.set("section", draft.section);
      payload.set("prompt", draft.prompt);
      payload.set(
        "options",
        JSON.stringify(
          draft.options.map((option) => ({
            label: option.label,
            text: option.text,
            imagePath: null,
          })),
        ),
      );
      payload.set("correctLabel", draft.correctLabel);
      payload.set("weight", "1");
      payload.set("existingImage", "");
      payload.set("existingAudio", "");
      return saveQuestionAction(payload);
    }
    if (draft.kind === "hanzi_blank") {
      return saveImportedInteractiveQuestionAction({
        testId,
        type: "hanzi_blank",
        prompt: draft.prompt,
        config: { choices: draft.choices, blankCount: 1 },
        answerKey: { correctLabel: draft.correctLabel },
      });
    }
    if (draft.kind === "matching") {
      return saveImportedInteractiveQuestionAction({
        testId,
        type: "matching",
        prompt: draft.prompt,
        config: {
          leftItems: draft.leftItems,
          rightItems: draft.rightItems,
        },
        answerKey: { matches: draft.matches },
      });
    }
    if (draft.kind === "rearrange_sentence") {
      return saveInteractiveQuestionAction({
        testId,
        type: "rearrange_sentence",
        section: draft.section,
        prompt: draft.prompt,
        weight: 1,
        config: { tokens: draft.tokens },
        answerKey: { order: draft.order },
      });
    }
    return saveInteractiveQuestionAction({
      testId,
      type: "writing",
      section: draft.section,
      prompt: draft.prompt,
      weight: 1,
      config: { maxChars: draft.maxChars },
      answerKey: {},
    });
  }

  async function saveAll() {
    setSaving(true);
    setSummary(null);
    let succeeded = 0;
    const failures: string[] = [];

    for (let index = 0; index < drafts.length; index += 1) {
      setProgress(`Menyimpan soal ${index + 1} dari ${drafts.length}...`);
      const draft = drafts[index];
      try {
        const result = await saveDraft(draft);
        if (result.ok) {
          succeeded += 1;
        } else {
          failures.push(`Soal ${index + 1} (${KIND_LABEL[draft.kind]}): ${result.error}`);
        }
      } catch {
        failures.push(`Soal ${index + 1} (${KIND_LABEL[draft.kind]}): gagal menyimpan.`);
      }
    }

    setSaving(false);
    setProgress(null);
    setSummary([
      `Berhasil disimpan: ${succeeded} soal.`,
      ...failures,
    ]);
    if (succeeded > 0) {
      toast(`${succeeded} soal berhasil diimpor.`);
      router.refresh();
    }
  }

  return (
    <>
      <Button
        variant="secondary"
        icon={<Upload size={15} strokeWidth={1.5} aria-hidden="true" />}
        onClick={() => setOpen(true)}
        disabled={disabled}
      >
        Impor Word/Excel
      </Button>
      <Dialog
        open={open}
        onClose={close}
        presentation="drawer"
        title="Impor soal dari Word/Excel"
        description="Soal disimpan sebagai draf yang dapat diperiksa dan diedit lagi setelah impor."
        footer={
          <>
            <Button variant="secondary" onClick={close} disabled={saving}>
              {summary ? "Tutup" : "Batal"}
            </Button>
            {!summary ? (
              <Button
                onClick={saveAll}
                loading={saving}
                disabled={drafts.length === 0}
              >
                Impor {drafts.length} soal
              </Button>
            ) : null}
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field
            label="File soal"
            htmlFor="spreadsheet-file"
            hint="Excel (.xlsx) atau CSV dengan kolom: bagian, tipe, soal, pilihan, kunci, pasangan, maks_karakter. Word (.docx) memakai nomor soal dan opsi A.–E. Media ditambahkan setelah impor."
            required
          >
            <input
              id="spreadsheet-file"
              type="file"
              accept=".xlsx,.xls,.csv,.docx"
              onChange={(event) => {
                void handleFile(event.currentTarget.files?.[0] ?? null);
                event.currentTarget.value = "";
              }}
              disabled={saving}
              className="block w-full text-sm text-text file:mr-3 file:rounded-[2px] file:border file:border-border file:bg-surface file:px-3 file:py-2 file:text-sm file:text-text"
            />
          </Field>

          <Field label="Bagian untuk soal Word" htmlFor="word-section">
            <Select
              id="word-section"
              value={wordSection}
              onChange={(event) =>
                setWordSection(event.target.value as ImportSection)
              }
              disabled={saving}
            >
              <option value="reading">Reading</option>
              <option value="listening">Listening</option>
            </Select>
          </Field>

          {fileName ? (
            <p className="font-mono text-xs text-text-muted">{fileName}</p>
          ) : null}

          {progress ? (
            <p className="text-sm text-text-muted" role="status">
              {progress}
            </p>
          ) : null}

          {summary ? (
            <Alert tone={summary.length > 1 ? "warning" : "success"}>
              <span className="flex flex-col gap-1">
                {summary.map((line, index) => (
                  <span key={index}>{line}</span>
                ))}
              </span>
            </Alert>
          ) : null}

          {errors.length > 0 ? (
            <Alert tone="warning">
              <span className="flex flex-col gap-1">
                {errors.map((line, index) => (
                  <span key={index}>{line}</span>
                ))}
              </span>
            </Alert>
          ) : null}

          {drafts.length > 0 ? (
            <div className="max-h-72 overflow-y-auto rounded-[3px] border border-border">
              {drafts.map((draft, index) => (
                <div
                  key={index}
                  className="flex items-center gap-3 border-b border-border px-3 py-2 last:border-b-0"
                >
                  <span className="w-8 shrink-0 font-mono text-xs tabular">
                    {index + 1}
                  </span>
                  <span className="shrink-0 rounded-sm border border-border px-1.5 py-0.5 text-[11px] font-medium text-text-muted">
                    {KIND_LABEL[draft.kind]}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-cjk text-sm" lang="zh-Hans">
                      {draft.prompt}
                    </span>
                    <span className="block text-xs text-text-muted">
                      {draftSummary(draft)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}

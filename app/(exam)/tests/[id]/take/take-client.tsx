"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, ListChecks, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { QuestionView } from "@/components/student/question-view";
import { PromptText } from "@/components/ui/prompt-text";
import type { PdfOverlay } from "@/components/student/pdf-page-overlays";
import { PdfQuestionView } from "@/components/student/pdf-question-view";
import { RearrangeAnswer } from "@/components/student/rearrange-answer";
import { cn } from "@/lib/utils";
import {
  saveInteractiveAnswerAction,
  saveAnswerAction,
  submitAttemptAction,
} from "@/app/(student)/tests/actions";

export type TakeQuestion = {
  id: string;
  number: number;
  section: "listening" | "reading";
  prompt: string;
  imagePath: string | null;
  audioPath: string | null;
  pdfPath: string | null;
  pdfOverlays: PdfOverlay[];
  options: { id: string; label: string; text: string; imagePath: string | null; imageUrl: string | null }[];
  questionType: "multiple_choice" | "matching" | "hanzi_blank" | "rearrange_sentence" | "writing";
  interactionConfig: import("@/lib/supabase/database.types").Json;
};

type SaveState = "saving" | "saved" | "error";

const BACKOFF_MS = [1000, 3000, 6000];
const LETTERS = ["A", "B", "C", "D", "E"] as const;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function mediaUrl(path: string | null): string | null {
  if (!path) return null;
  return `/api/media?path=${encodeURIComponent(path)}`;
}

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** Jawaban interaktif dianggap terisi hanya jika benar-benar berisi. */
function hasInteractiveAnswer(
  answer: Record<string, unknown> | undefined,
): boolean {
  if (!answer) return false;

  const matches = answer.matches;
  if (matches && typeof matches === "object" && !Array.isArray(matches)) {
    return Object.keys(matches).length > 0;
  }
  if (Array.isArray(answer.order)) return answer.order.length > 0;
  if (typeof answer.text === "string") return answer.text.trim().length > 0;
  return typeof answer.selectedLabel === "string" && answer.selectedLabel.length > 0;
}

/**
 * Payload kosong dipakai untuk menghapus jawaban di database. Menormalkan
 * `{ matches: {} }`, `{ order: [] }`, dan `{ selectedLabel: "" }` menjadi `{}`
 * agar tidak tersimpan sebagai jawaban yang dianggap terisi.
 */
function normalizeInteractiveAnswer(
  answer: Record<string, unknown>,
): Record<string, unknown> {
  const matches = answer.matches;
  if (
    matches &&
    typeof matches === "object" &&
    !Array.isArray(matches) &&
    Object.keys(matches).length === 0
  ) {
    return {};
  }
  if (Array.isArray(answer.order) && answer.order.length === 0) return {};
  if (answer.selectedLabel === "") return {};
  if (typeof answer.text === "string" && answer.text.trim() === "") return {};
  return answer;
}

function hanziChoiceKey(label: string, text: string): string {
  return `${label}::${text}`;
}

/**
 * Kunci opsi isian Hanzi yang sudah dipilih pada soal hanzi_blank lain.
 * Bank kata dipakai bersama antar-soal, jadi opsi yang sudah terpakai
 * disembunyikan dari soal berikutnya (label dan teks harus sama).
 */
function usedHanziChoiceKeys(
  questions: TakeQuestion[],
  answers: Record<string, Record<string, unknown>>,
  excludeQuestionId: string,
): Set<string> {
  const used = new Set<string>();
  for (const question of questions) {
    if (question.id === excludeQuestionId) continue;
    if (question.questionType !== "hanzi_blank") continue;
    const label = answers[question.id]?.selectedLabel;
    if (typeof label !== "string" || label.length === 0) continue;
    const cfg = question.interactionConfig as {
      choices?: { label: string; text: string }[];
    };
    const text = cfg.choices?.find((choice) => choice.label === label)?.text;
    if (text !== undefined) used.add(hanziChoiceKey(label, text));
  }
  return used;
}

function Watermark({ name }: { name: string }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 select-none overflow-hidden"
    >
      <div className="grid h-full w-full grid-cols-2 gap-16 p-6 text-xs text-[rgba(26,26,26,0.06)] sm:grid-cols-3">
        {Array.from({ length: 18 }).map((_, index) => (
          <span key={index} className="-rotate-[30deg] whitespace-nowrap">
            {name}
          </span>
        ))}
      </div>
    </div>
  );
}

function InteractiveQuestionView({
  question,
  answer,
  disabled,
  onChange,
  usedChoiceKeys = new Set<string>(),
}: {
  question: TakeQuestion;
  answer: Record<string, unknown>;
  disabled: boolean;
  onChange: (answer: Record<string, unknown>) => void;
  usedChoiceKeys?: Set<string>;
}) {
  const config = question.interactionConfig as {
    leftItems?: { id: string; text: string; imagePath?: string | null }[];
    rightItems?: { id: string; text: string; imagePath?: string | null }[];
    choices?: { label: string; text: string }[];
    tokens?: { id: string; text: string; translation?: string }[];
    maxChars?: number;
  };

  // ── Matching state ──────────────────────────────────────────────────────
  const [matches, setMatches] = React.useState<Record<string, string>>(
    (answer.matches as Record<string, string>) ?? {},
  );
  const [pendingLeft, setPendingLeft] = React.useState<string | null>(null);
  const leftRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const rightRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const matchContainerRef = React.useRef<HTMLDivElement>(null);
  const [lines, setLines] = React.useState<
    { leftId: string; rightId: string; x1: number; y1: number; x2: number; y2: number }[]
  >([]);

  const recalcLines = React.useCallback(() => {
    const container = matchContainerRef.current;
    if (!container) return;
    const cr = container.getBoundingClientRect();
    setLines(
      Object.entries(matches)
        .map(([leftId, rightId]) => {
          const lEl = leftRefs.current[leftId];
          const rEl = rightRefs.current[rightId];
          if (!lEl || !rEl) return null;
          const lr = lEl.getBoundingClientRect();
          const rr = rEl.getBoundingClientRect();
          return {
            leftId,
            rightId,
            x1: lr.right - cr.left,
            y1: lr.top + lr.height / 2 - cr.top,
            x2: rr.left - cr.left,
            y2: rr.top + rr.height / 2 - cr.top,
          };
        })
        .filter(Boolean) as typeof lines,
    );
  }, [matches]);

  React.useEffect(() => {
    recalcLines();
    const obs = new ResizeObserver(recalcLines);
    if (matchContainerRef.current) obs.observe(matchContainerRef.current);
    return () => obs.disconnect();
  }, [recalcLines]);

  function handleClickLeft(id: string) {
    if (disabled) return;
    if (matches[id]) {
      const next = { ...matches };
      delete next[id];
      setMatches(next);
      onChange({ matches: next });
      if (pendingLeft === id) setPendingLeft(null);
      return;
    }
    setPendingLeft((prev) => (prev === id ? null : id));
  }

  function handleClickRight(id: string) {
    if (disabled) return;
    const existingLeft = Object.keys(matches).find((k) => matches[k] === id);
    if (existingLeft && !pendingLeft) {
      const next = { ...matches };
      delete next[existingLeft];
      setMatches(next);
      onChange({ matches: next });
      return;
    }
    if (!pendingLeft) return;
    setMatches((cur) => {
      const next = { ...cur };
      for (const [k, v] of Object.entries(next)) {
        if (v === id && k !== pendingLeft) delete next[k];
      }
      next[pendingLeft] = id;
      onChange({ matches: next });
      return next;
    });
    const lefts = config.leftItems ?? [];
    const nextLeft = lefts.find((item) => item.id !== pendingLeft && !matches[item.id]);
    setPendingLeft(nextLeft?.id ?? null);
  }

  // ── Hanzi Blank state ───────────────────────────────────────────────────
  const [hanziPopupOpen, setHanziPopupOpen] = React.useState(false);
  const [hanziPopupAbove, setHanziPopupAbove] = React.useState(false);
  const hanziPopupRef = React.useRef<HTMLDivElement>(null);
  const hanziTriggerRef = React.useRef<HTMLButtonElement>(null);
  const selectedLabel = typeof answer.selectedLabel === "string" ? answer.selectedLabel : null;
  const selectedHanziText = config.choices?.find((c) => c.label === selectedLabel)?.text;
  // Opsi yang sudah dipilih di soal hanzi_blank lain disembunyikan; huruf
  // opsi tetap memakai indeks asli agar label A-F tidak berubah.
  const visibleHanziChoices = (config.choices ?? [])
    .map((choice, idx) => ({ choice, idx }))
    .filter(
      ({ choice }) =>
        !usedChoiceKeys.has(hanziChoiceKey(choice.label, choice.text)),
    );

  function toggleHanziPopup() {
    if (disabled) return;
    if (!hanziPopupOpen) {
      const rect = hanziTriggerRef.current?.getBoundingClientRect();
      if (rect) {
        const estimatedHeight = visibleHanziChoices.length * 37 + 12;
        setHanziPopupAbove(
          rect.bottom + estimatedHeight > window.innerHeight - 12,
        );
      }
    }
    setHanziPopupOpen((v) => !v);
  }

  // ── Writing (karangan) state ────────────────────────────────────────────
  const writingMaxChars = Math.min(
    Math.max(config.maxChars ?? 1000, 50),
    5000,
  );
  const [writingText, setWritingText] = React.useState(
    typeof answer.text === "string" ? answer.text : "",
  );
  const writingTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (writingTimerRef.current !== null) {
        window.clearTimeout(writingTimerRef.current);
      }
    };
  }, []);

  function flushWriting(value: string) {
    if (writingTimerRef.current !== null) {
      window.clearTimeout(writingTimerRef.current);
      writingTimerRef.current = null;
    }
    onChange(value.trim() ? { text: value } : {});
  }

  function handleWritingChange(value: string) {
    setWritingText(value);
    if (writingTimerRef.current !== null) {
      window.clearTimeout(writingTimerRef.current);
    }
    writingTimerRef.current = window.setTimeout(() => {
      writingTimerRef.current = null;
      onChange(value.trim() ? { text: value } : {});
    }, 800);
  }

  React.useEffect(() => {
    if (!hanziPopupOpen) return;
    function handler(e: MouseEvent) {
      if (
        hanziPopupRef.current && !hanziPopupRef.current.contains(e.target as Node) &&
        hanziTriggerRef.current && !hanziTriggerRef.current.contains(e.target as Node)
      ) {
        setHanziPopupOpen(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [hanziPopupOpen]);

  // ── Render ───────────────────────────────────────────────────────────────
  const leftItems = config.leftItems ?? [];
  const rightItems = config.rightItems ?? [];
  const pairedCount = Object.keys(matches).length;

  return (
    <article className="flex flex-col gap-6 rounded-[3px] border border-border bg-surface p-4 sm:p-6">
      <header className="flex flex-col gap-1">
        <p className="font-mono text-xs text-text-muted tabular">Soal {question.number}</p>
        <p className="text-xs text-text-muted">{question.section === "listening" ? "Listening" : "Reading"}</p>
      </header>

      {/* ── Hanzi Blank ────────────────────────────────────────────────── */}
      {question.questionType === "hanzi_blank" ? (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-text-muted">Klik kotak kosong untuk memilih kata Hanzi yang tepat.</p>
          <div className="relative inline-flex items-center gap-2 font-cjk text-question" lang="zh-Hans">
            <span>
              <PromptText text={question.prompt.split("{{blank}}")[0]} />
            </span>
            <span className="relative inline-flex">
              <button
                ref={hanziTriggerRef}
                type="button"
                disabled={disabled}
                onClick={toggleHanziPopup}
                aria-label="Pilih kata Hanzi"
                aria-expanded={hanziPopupOpen}
                className={cn(
                  "relative inline-flex min-w-24 items-center justify-between gap-2 rounded-[3px] border-2 px-3 py-1 font-cjk text-base transition-colors",
                  selectedLabel
                    ? "border-primary bg-primary-subtle text-primary"
                    : "border-border-strong bg-surface text-text-muted hover:border-primary",
                  disabled && "cursor-default opacity-70",
                )}
              >
                <span>{selectedHanziText ?? "___"}</span>
                {selectedLabel && !disabled ? (
                  <span
                    role="button"
                    aria-label="Hapus pilihan"
                    tabIndex={0}
                    onClick={(e) => { e.stopPropagation(); onChange({}); setHanziPopupOpen(false); }}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); onChange({}); setHanziPopupOpen(false); } }}
                    className="shrink-0 rounded-sm text-primary hover:text-text"
                  >
                    <X size={12} strokeWidth={2} aria-hidden="true" />
                  </span>
                ) : null}
              </button>

              {hanziPopupOpen && !disabled ? (
                <div
                  ref={hanziPopupRef}
                  role="listbox"
                  aria-label="Pilihan kata Hanzi"
                  className={cn(
                    "absolute left-0 z-[70] min-w-48 max-w-[calc(100vw-2rem)] rounded-[3px] border border-border-strong bg-surface shadow-sm",
                    hanziPopupAbove ? "bottom-full mb-1" : "top-full mt-1",
                  )}
                >
                  <div className="flex max-h-64 flex-col overflow-y-auto py-1">
                    {visibleHanziChoices.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-text-muted">
                        Semua pilihan sudah digunakan pada soal lain.
                      </p>
                    ) : (
                      visibleHanziChoices.map(({ choice, idx }) => (
                        <button
                          key={choice.label}
                          type="button"
                          role="option"
                          aria-selected={selectedLabel === choice.label}
                          onClick={() => { onChange({ selectedLabel: choice.label }); setHanziPopupOpen(false); }}
                          className={cn(
                            "flex items-center gap-3 px-3 py-2 text-left font-cjk text-sm transition-colors",
                            selectedLabel === choice.label ? "bg-primary-subtle text-primary" : "hover:bg-surface-muted",
                          )}
                        >
                          <span className="shrink-0 font-mono text-xs text-text-muted">{String.fromCharCode(65 + idx)}.</span>
                          <span lang="zh-Hans">{choice.text}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : null}
            </span>
            <span>
              <PromptText text={question.prompt.split("{{blank}}")[1] ?? ""} />
            </span>
          </div>
        </div>
      ) : question.questionType === "writing" ? (
        <div className="flex flex-col gap-3">
          <p className="font-cjk text-question" lang="zh-Hans">
            <PromptText text={question.prompt} />
          </p>
          {question.imagePath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={mediaUrl(question.imagePath) ?? undefined}
              alt="Gambar soal karangan"
              className="max-h-80 w-auto max-w-full rounded-[2px] border border-border object-contain"
            />
          ) : null}
          <label
            htmlFor={`writing-${question.id}`}
            className="text-xs font-medium text-text"
          >
            Karangan Anda
          </label>
          <textarea
            id={`writing-${question.id}`}
            value={writingText}
            onChange={(event) => handleWritingChange(event.target.value)}
            onBlur={() => flushWriting(writingText)}
            disabled={disabled}
            rows={8}
            maxLength={writingMaxChars}
            placeholder="Tulis karangan berdasarkan gambar di atas..."
            className="w-full rounded-[3px] border border-border-strong bg-surface px-3 py-2 font-cjk text-base leading-7 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
          />
          <p className="text-xs text-text-muted tabular">
            {writingText.length} / {writingMaxChars} karakter
          </p>
        </div>
      ) : (
        <p className="font-cjk text-question" lang="zh-Hans">
          <PromptText text={question.prompt} />
        </p>
      )}

      {/* ── Matching ────────────────────────────────────────────────────── */}
      {question.questionType === "matching" ? (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-text-muted">
            Klik item kiri, lalu klik pasangannya di kanan. Klik item yang sudah terpasang untuk melepasnya.
          </p>
          <p className="text-xs font-medium text-text">{pairedCount} dari {leftItems.length} pasangan terisi</p>

          <div ref={matchContainerRef} className="relative">
            <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
              <defs>
                <marker id={`arrow-${question.id}`} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                  <path d="M0,0 L0,6 L6,3 z" fill="var(--color-primary,#5a7a5a)" />
                </marker>
              </defs>
              {lines.map((line) => (
                <line
                  key={`${line.leftId}-${line.rightId}`}
                  x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2}
                  stroke="var(--color-primary,#5a7a5a)"
                  strokeWidth={2}
                  markerEnd={`url(#arrow-${question.id})`}
                />
              ))}
            </svg>

            <div className="grid grid-cols-2 gap-x-10 gap-y-2">
              <div className="flex flex-col gap-2">
                {leftItems.map((item, idx) => {
                  const isPaired = Boolean(matches[item.id]);
                  const isPending = pendingLeft === item.id;
                  return (
                    <button
                      key={item.id}
                      ref={(el) => { leftRefs.current[item.id] = el; }}
                      type="button"
                      onClick={() => handleClickLeft(item.id)}
                      disabled={disabled}
                      aria-pressed={isPending}
                      className={cn(
                        "flex min-h-11 w-full items-center gap-2 rounded-[3px] border-2 px-3 py-2 text-left text-sm transition-colors",
                        isPending ? "border-primary bg-primary-subtle"
                          : isPaired ? "border-primary/40 bg-primary-subtle/40"
                            : "border-border-strong bg-surface hover:border-primary hover:bg-surface-muted",
                        disabled && "cursor-default",
                      )}
                    >
                      <span className="shrink-0 font-mono text-xs text-text-muted">{idx + 1}.</span>
                      {item.imagePath ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={mediaUrl(item.imagePath) ?? undefined} alt="" className="max-h-16 w-auto max-w-28 object-contain" />
                      ) : null}
                      {item.text ? <span className="font-cjk" lang="zh-Hans">{item.text}</span> : null}
                      {isPaired ? (
                        <span className="ml-auto shrink-0 font-mono text-xs font-bold text-primary">
                          {String.fromCharCode(65 + rightItems.findIndex((r) => r.id === matches[item.id]))}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-col gap-2">
                {rightItems.map((item, idx) => {
                  const isMatchedByPending = pendingLeft ? matches[pendingLeft] === item.id : false;
                  const isUsed = Object.values(matches).includes(item.id);
                  return (
                    <button
                      key={item.id}
                      ref={(el) => { rightRefs.current[item.id] = el; }}
                      type="button"
                      onClick={() => handleClickRight(item.id)}
                      disabled={disabled}
                      aria-pressed={isMatchedByPending}
                      className={cn(
                        "flex min-h-11 w-full items-center gap-2 rounded-[3px] border-2 px-3 py-2 text-left text-sm transition-colors",
                        isMatchedByPending ? "border-primary bg-primary-subtle"
                          : isUsed ? "border-primary/40 bg-primary-subtle/40"
                            : pendingLeft ? "border-border-strong bg-surface hover:border-primary hover:bg-surface-muted"
                              : "border-border-strong bg-surface",
                        disabled && "cursor-default",
                      )}
                    >
                      <span className="shrink-0 font-mono text-xs font-semibold text-text-muted">{String.fromCharCode(65 + idx)}.</span>
                      {item.imagePath ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={mediaUrl(item.imagePath) ?? undefined} alt="" className="max-h-16 w-auto max-w-28 object-contain" />
                      ) : null}
                      {item.text ? <span className="font-cjk" lang="zh-Hans">{item.text}</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {pairedCount > 0 && !disabled ? (
            <div>
              <Button type="button" variant="secondary" size="sm"
                onClick={() => { setPendingLeft(null); setMatches({}); onChange({ matches: {} }); }}
                disabled={disabled}
              >
                Hapus semua pasangan
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* ── Rearrange ───────────────────────────────────────────────────── */}
      {question.questionType === "rearrange_sentence" ? (
        <RearrangeAnswer
          tokens={config.tokens ?? []}
          questionId={question.id}
          order={(answer.order as string[] | undefined) ?? []}
          disabled={disabled}
          onChange={(order) => onChange({ order })}
        />
      ) : null}
    </article>
  );
}
export function TakeClient({
  attemptId,
  testId,
  testTitle,
  expiresAt,
  serverNow,
  questions,
  initialAnswers,
  initialInteractiveAnswers,
  studentName,
}: {
  attemptId: string;
  testId: string;
  testTitle: string;
  expiresAt: string;
  serverNow: string;
  questions: TakeQuestion[];
  initialAnswers: Record<string, string>;
  initialInteractiveAnswers: Record<string, Record<string, unknown>>;
  studentName: string;
}) {
  const router = useRouter();
  const expiresMs = React.useMemo(() => new Date(expiresAt).getTime(), [expiresAt]);
  const serverNowMs = React.useMemo(
    () => new Date(serverNow).getTime(),
    [serverNow],
  );
  // Waktu berjalan memakai performance.now() (monoton), bukan jam perangkat.
  const perfStartRef = React.useRef(0);

  const [nowMs, setNowMs] = React.useState(() =>
    Math.max(0, new Date(serverNow).getTime()),
  );

  React.useEffect(() => {
    perfStartRef.current = performance.now();
  }, [serverNow]);
  const [answers, setAnswers] =
    React.useState<Record<string, string>>(initialAnswers);
  const [interactiveAnswers, setInteractiveAnswers] = React.useState<Record<string, Record<string, unknown>>>(initialInteractiveAnswers);
  const answersRef = React.useRef(answers);
  const interactiveAnswersRef = React.useRef(interactiveAnswers);
  const failedSavesRef = React.useRef<Set<string>>(new Set());
  const [saveState, setSaveState] = React.useState<Record<string, SaveState>>({});
  // Antrean per soal: pilihan terbaru selalu disimpan setelah pilihan sebelumnya,
  // sehingga respons lama tidak bisa menimpa jawaban yang lebih baru.
  const saveQueueRef = React.useRef<Record<string, Promise<void>>>({});
  const [currentIndex, setCurrentIndex] = React.useState(0);
  const [navOpen, setNavOpen] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [announcement, setAnnouncement] = React.useState("");
  const submittedRef = React.useRef(false);
  const announcedRef = React.useRef({ five: false, one: false });

  React.useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  React.useEffect(() => {
    interactiveAnswersRef.current = interactiveAnswers;
  }, [interactiveAnswers]);

  const submit = React.useCallback(
    async (force = false) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      setError(null);

      // Tunggu autosave yang masih berjalan agar jawaban terakhir ikut dinilai.
      await Promise.allSettled(Object.values(saveQueueRef.current));

      // Jangan kumpulkan jika masih ada jawaban yang gagal tersimpan. Pengguna
      // dapat mencoba lagi; saat waktu habis, submit tetap dipaksa.
      if (!force && failedSavesRef.current.size > 0) {
        submittedRef.current = false;
        setSubmitting(false);
        setError(
          "Beberapa jawaban belum tersimpan. Periksa koneksi, lalu coba lagi.",
        );
        return;
      }

      let result: Awaited<ReturnType<typeof submitAttemptAction>>;
      try {
        result = await submitAttemptAction(attemptId);
      } catch {
        result = {
          ok: false,
          error: "Gagal mengumpulkan. Periksa koneksi, lalu coba lagi.",
        };
      }

      if (!result.ok) {
        submittedRef.current = false;
        setSubmitting(false);
        setError(result.error);
        return;
      }

      router.replace(`/tests/${testId}/done`);
    },
    [attemptId, router, testId],
  );

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      const value = serverNowMs + (performance.now() - perfStartRef.current);
      setNowMs(value);
      const remaining = expiresMs - value;

      if (remaining <= 300000 && remaining > 0 && !announcedRef.current.five) {
        announcedRef.current.five = true;
        setAnnouncement("Waktu tersisa 5 menit.");
      }
      if (remaining <= 60000 && remaining > 0 && !announcedRef.current.one) {
        announcedRef.current.one = true;
        setAnnouncement("Waktu tersisa 1 menit.");
      }
      if (remaining <= 0) {
        void submit(true);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [expiresMs, serverNowMs, submit]);

  const unsaved = Object.entries(saveState).some(
    ([questionId, state]) =>
      state !== "saved" &&
      Boolean(answers[questionId] || hasInteractiveAnswer(interactiveAnswers[questionId])),
  );
  const unsavedRef = React.useRef(unsaved);
  React.useEffect(() => {
    unsavedRef.current = unsaved;
  }, [unsaved]);

  React.useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!unsavedRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  const current = questions[currentIndex];
  const answeredCount = questions.filter((question) =>
    question.questionType === "multiple_choice"
      ? Boolean(answers[question.id])
      : hasInteractiveAnswer(interactiveAnswers[question.id]),
  ).length;
  const unanswered = questions.length - answeredCount;
  const remainingMs = Math.max(0, expiresMs - nowMs);
  const lowTime = remainingMs <= 5 * 60 * 1000;

  async function persist(questionId: string, optionId: string) {
    setSaveState((state) => ({ ...state, [questionId]: "saving" }));

    for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt += 1) {
      if (attempt > 0) await sleep(BACKOFF_MS[attempt - 1]);
      if (answersRef.current[questionId] !== optionId) return;

      let ok = false;
      try {
        const result = await saveAnswerAction(attemptId, questionId, optionId);
        ok = result.ok;
      } catch {
        ok = false;
      }

      if (ok) {
        failedSavesRef.current.delete(questionId);
        if (answersRef.current[questionId] === optionId) {
          setSaveState((state) => ({ ...state, [questionId]: "saved" }));
        }
        return;
      }

      if (attempt === BACKOFF_MS.length) {
        if (answersRef.current[questionId] === optionId) {
          failedSavesRef.current.add(questionId);
          setSaveState((state) => ({ ...state, [questionId]: "error" }));
        }
      }
    }
  }

  function enqueuePersist(questionId: string, optionId: string) {
    const previous = saveQueueRef.current[questionId] ?? Promise.resolve();
    saveQueueRef.current[questionId] = previous
      .catch(() => undefined)
      .then(() => persist(questionId, optionId));
  }

  async function persistInteractive(questionId: string, answer: Record<string, unknown>) {
    setSaveState((state) => ({ ...state, [questionId]: "saving" }));
    const serialized = JSON.stringify(answer);

    for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt += 1) {
      if (attempt > 0) await sleep(BACKOFF_MS[attempt - 1]);
      if (JSON.stringify(interactiveAnswersRef.current[questionId] ?? {}) !== serialized) {
        return;
      }

      let ok = false;
      try {
        const result = await saveInteractiveAnswerAction(attemptId, questionId, answer);
        ok = result.ok;
      } catch {
        ok = false;
      }

      if (ok) {
        failedSavesRef.current.delete(questionId);
        if (JSON.stringify(interactiveAnswersRef.current[questionId] ?? {}) === serialized) {
          setSaveState((state) => ({ ...state, [questionId]: "saved" }));
        }
        return;
      }

      if (attempt === BACKOFF_MS.length) {
        if (JSON.stringify(interactiveAnswersRef.current[questionId] ?? {}) === serialized) {
          failedSavesRef.current.add(questionId);
          setSaveState((state) => ({ ...state, [questionId]: "error" }));
        }
      }
    }
  }

  function answerInteractive(answer: Record<string, unknown>) {
    if (!current) return;
    const next = normalizeInteractiveAnswer(answer);
    setInteractiveAnswers((state) => ({ ...state, [current.id]: next }));
    interactiveAnswersRef.current = {
      ...interactiveAnswersRef.current,
      [current.id]: next,
    };
    const previous = saveQueueRef.current[current.id] ?? Promise.resolve();
    saveQueueRef.current[current.id] = previous
      .catch(() => undefined)
      .then(() => persistInteractive(current.id, next));
  }

  function chooseOption(optionId: string) {
    if (!current) return;
    setAnswers((state) => ({ ...state, [current.id]: optionId }));
    enqueuePersist(current.id, optionId);
  }

  function retryCurrent() {
    if (!current) return;
    const interactiveAnswer = interactiveAnswers[current.id];
    if (hasInteractiveAnswer(interactiveAnswer)) {
      const previous = saveQueueRef.current[current.id] ?? Promise.resolve();
      saveQueueRef.current[current.id] = previous
        .catch(() => undefined)
        .then(() => persistInteractive(current.id, interactiveAnswer));
      return;
    }
    const optionId = answers[current.id];
    if (optionId) enqueuePersist(current.id, optionId);
  }

  function goTo(index: number) {
    if (index < 0 || index >= questions.length) return;
    setCurrentIndex(index);
    setNavOpen(false);
  }

  const keyHandlerRef = React.useRef<(event: KeyboardEvent) => void>(() => {});

  React.useEffect(() => {
    keyHandlerRef.current = (event: KeyboardEvent) => {
      if (navOpen || confirmOpen || submitting) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
      ) {
        return;
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setCurrentIndex((index) => Math.max(0, index - 1));
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        setCurrentIndex((index) =>
          Math.min(questions.length - 1, index + 1),
        );
        return;
      }

      const letter = event.key.toUpperCase();
      const letterIndex = LETTERS.indexOf(letter as (typeof LETTERS)[number]);
      if (letterIndex >= 0 && current) {
        const option = current.options[letterIndex];
        if (option) {
          event.preventDefault();
          chooseOption(option.id);
        }
      }
    };
  });

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      keyHandlerRef.current(event);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!current) {
    return (
      <div className="mx-auto max-w-[720px] px-4 py-8">
        <Alert tone="error">
          Tes ini belum memiliki soal. Hubungi pengajar.
        </Alert>
      </div>
    );
  }

  const currentSaveState = saveState[current.id];

  const saveLabel =
    currentSaveState === "saving"
      ? "Menyimpan..."
      : currentSaveState === "error"
        ? "Belum tersimpan"
        : currentSaveState === "saved"
          ? "Tersimpan"
          : "";

  const navGrid = (
    <div className="grid grid-cols-5 gap-2 sm:grid-cols-6 lg:grid-cols-6">
      {questions.map((question, index) => {
        const answered =
          question.questionType === "multiple_choice"
            ? Boolean(answers[question.id])
            : hasInteractiveAnswer(interactiveAnswers[question.id]);
        const active = index === currentIndex;
        const failed = saveState[question.id] === "error";
        return (
          <button
            key={question.id}
            type="button"
            onClick={() => goTo(index)}
            aria-label={`Soal ${question.number}${answered ? ", terjawab" : ", belum dijawab"}`}
            aria-current={active ? "true" : undefined}
            className={[
              "flex size-10 items-center justify-center rounded-sm border font-mono text-sm tabular transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
              failed
                ? "border-2 border-accent bg-accent-subtle text-accent"
                : answered
                  ? "border-success bg-success-subtle text-success"
                  : "border-accent bg-accent-subtle text-accent",
              active ? "outline-2 outline-offset-2 outline-primary" : "",
            ].join(" ")}
          >
            {question.number}
          </button>
        );
      })}
    </div>
  );

  const navLegend = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="size-2.5 rounded-[1px] border border-success bg-success-subtle"
        />
        Terjawab
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="size-2.5 rounded-[1px] border border-accent bg-accent-subtle"
        />
        Belum dijawab
      </span>
    </div>
  );

  return (
    <div className="min-h-screen bg-bg">
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <header className="sticky top-0 z-30 border-b border-border bg-surface">
        <div className="mx-auto flex h-14 w-full max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
          <h1 className="truncate text-sm font-semibold text-text">
            {testTitle}
          </h1>
          <div className="hidden text-xs text-text-muted sm:block">
            {answeredCount} dari {questions.length} terjawab
          </div>
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className={`font-mono text-timer font-medium tabular ${
                lowTime ? "text-accent" : "text-text"
              }`}
            >
              {formatRemaining(remainingMs)}
            </span>
            <button
              type="button"
              onClick={() => setNavOpen(true)}
              className="rounded-sm border border-border-strong p-2 text-text hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:hidden"
              aria-label="Daftar soal"
            >
              <ListChecks size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-border px-4 py-2 text-xs text-text-muted sm:hidden">
          <span>
            {answeredCount} dari {questions.length} terjawab
          </span>
          <span>Soal {current.number}</span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6">
        {error && !confirmOpen ? (
          <div className="pb-4">
            <Alert tone="error">{error}</Alert>
          </div>
        ) : null}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="flex max-w-[720px] flex-col gap-4">
            <div className="flex min-h-5 items-center justify-between gap-3 text-xs">
              <span className="text-text-muted">
                Soal {current.number} dari {questions.length}
              </span>
              <span className="flex items-center gap-2">
                <span
                  aria-live="polite"
                  className={
                    currentSaveState === "error"
                      ? "text-accent"
                      : "text-text-muted"
                  }
                >
                  {saveLabel}
                </span>
                {currentSaveState === "error" ? (
                  <button
                    type="button"
                    onClick={retryCurrent}
                    className="text-primary underline underline-offset-2"
                  >
                    Coba lagi
                  </button>
                ) : null}
              </span>
            </div>

            <div className="relative select-none">
              <Watermark name={studentName} />
              <div className="relative z-0">
                  {current.pdfPath ? (
                    <PdfQuestionView
                      key={current.id}
                      question={current}
                      answer={interactiveAnswers[current.id] ?? {}}
                      disabled={submitting}
                      onChange={answerInteractive}
                      onChooseOption={chooseOption}
                      selectedOptionId={answers[current.id] ?? null}
                      usedChoiceKeys={usedHanziChoiceKeys(
                        questions,
                        interactiveAnswers,
                        current.id,
                      )}
                    />
                  ) : current.questionType === "multiple_choice" ? (
                    <QuestionView
                      question={{
                        number: current.number,
                        section: current.section,
                        prompt: current.prompt,
                        imageUrl: mediaUrl(current.imagePath),
                        audioUrl: mediaUrl(current.audioPath),
                        options: current.options.map((option) => ({ ...option, imageUrl: option.imageUrl })),
                      }}
                      selectedOptionId={answers[current.id] ?? null}
                      onSelect={chooseOption}
                      disabled={submitting}
                    />
                  ) : (
                    <InteractiveQuestionView
                      key={current.id}
                      question={current}
                      answer={interactiveAnswers[current.id] ?? {}}
                      disabled={submitting}
                      onChange={answerInteractive}
                      usedChoiceKeys={usedHanziChoiceKeys(
                        questions,
                        interactiveAnswers,
                        current.id,
                      )}
                    />
                  )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <Button
                variant="secondary"
                onClick={() => goTo(currentIndex - 1)}
                disabled={currentIndex === 0}
                icon={
                  <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
                }
              >
                Sebelumnya
              </Button>
              <Button
                onClick={() => goTo(currentIndex + 1)}
                disabled={currentIndex === questions.length - 1}
              >
                Berikutnya
                <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </div>
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-20 flex flex-col gap-4 rounded-md border border-border bg-surface p-4">
              <p className="text-xs font-medium text-text">Daftar soal</p>
              <p className="text-xs text-text-muted">
                {answeredCount} dari {questions.length} terjawab
              </p>
              {navGrid}
              {navLegend}
              <Button onClick={() => setConfirmOpen(true)}>Kumpulkan</Button>
            </div>
          </aside>
        </div>
      </main>

      <Dialog
        open={navOpen}
        onClose={() => setNavOpen(false)}
        title="Daftar soal"
        description={`${answeredCount} dari ${questions.length} terjawab`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setNavOpen(false)}>
              Tutup
            </Button>
            <Button
              onClick={() => {
                setNavOpen(false);
                setConfirmOpen(true);
              }}
            >
              Kumpulkan
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {navGrid}
          {navLegend}
        </div>
      </Dialog>

      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Kumpulkan jawaban?"
        description="Jawaban tidak dapat diubah setelah dikumpulkan."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setConfirmOpen(false)}
              disabled={submitting}
            >
              Batal
            </Button>
            <Button onClick={() => void submit()} loading={submitting}>
              Kumpulkan
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {unanswered > 0 ? (
            <Alert tone="warning">
              Masih ada {unanswered} soal yang belum dijawab. Soal kosong
              dihitung salah.
            </Alert>
          ) : (
            <p className="text-sm text-text">
              Semua {questions.length} soal sudah dijawab.
            </p>
          )}
          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Dialog>
    </div>
  );
}

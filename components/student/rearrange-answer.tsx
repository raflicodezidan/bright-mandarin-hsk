"use client";

import * as React from "react";
import { GripVertical, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { shuffleForSeed } from "@/lib/shuffle";
import { cn } from "@/lib/utils";

export type RearrangeToken = { id: string; text: string; translation?: string };

type DragState = {
  tokenId: string;
  from: "bank" | "slot";
} | null;

function normalizeOrder(order: string[]): string[] {
  return order.filter((id, index) => order.indexOf(id) === index);
}

/**
 * Susun kalimat dengan slot bernomor. Token dapat diseret dari bank kata ke
 * slot, dipindahkan antar slot, atau dikembalikan ke bank. Klik/ketuk tetap
 * tersedia sebagai alternatif untuk layar sentuh dan keyboard.
 *
 * Hanya susunan yang lengkap yang diteruskan ke `onChange` agar payload yang
 * disimpan selalu memakai setiap token tepat satu kali. Saat susunan menjadi
 * tidak lengkap, jawaban lama dikosongkan supaya jawaban tersimpan tidak
 * berbeda dengan yang terlihat murid.
 */
export function RearrangeAnswer({
  tokens,
  questionId,
  order,
  disabled,
  onChange,
}: {
  tokens: RearrangeToken[];
  questionId: string;
  order: string[];
  disabled: boolean;
  onChange: (order: string[]) => void;
}) {
  const tokenById = React.useMemo(
    () => new Map(tokens.map((token) => [token.id, token])),
    [tokens],
  );
  const total = tokens.length;

  const [arranged, setArranged] = React.useState<string[]>(() =>
    normalizeOrder(order).filter((id) => tokenById.has(id)),
  );
  const [drag, setDrag] = React.useState<DragState>(null);
  const [overSlot, setOverSlot] = React.useState<number | null>(null);
  const [overBank, setOverBank] = React.useState(false);
  const suppressClickRef = React.useRef(false);
  const committedRef = React.useRef<"full" | "empty">(
    normalizeOrder(order).filter((id) => tokenById.has(id)).length === total
      ? "full"
      : "empty",
  );

  const shuffled = React.useMemo(
    () => shuffleForSeed(tokens.map((token) => token.id), questionId),
    [tokens, questionId],
  );
  const remaining = shuffled.filter((id) => !arranged.includes(id));
  const helpId = React.useId();

  function commit(next: string[]) {
    setArranged(next);
    if (next.length === total) {
      committedRef.current = "full";
      onChange(next);
      return;
    }
    if (committedRef.current === "full") {
      committedRef.current = "empty";
      onChange([]);
    }
  }

  function placeToken(tokenId: string, index: number) {
    if (disabled || !tokenById.has(tokenId)) return;
    const next = arranged.filter((id) => id !== tokenId);
    const target = Math.max(0, Math.min(index, next.length));
    next.splice(target, 0, tokenId);
    commit(next);
  }

  function removeToken(tokenId: string) {
    if (disabled) return;
    commit(arranged.filter((id) => id !== tokenId));
  }

  function moveToken(index: number, target: number) {
    if (disabled || target < 0 || target >= arranged.length) return;
    const next = [...arranged];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    commit(next);
  }

  function startDrag(
    event: React.DragEvent<HTMLElement>,
    tokenId: string,
    from: "bank" | "slot",
  ) {
    if (disabled) {
      event.preventDefault();
      return;
    }
    suppressClickRef.current = true;
    setDrag({ tokenId, from });
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-hsk-token", tokenId);
    event.dataTransfer.setData("text/plain", tokenId);
  }

  function endDrag() {
    setDrag(null);
    setOverSlot(null);
    setOverBank(false);
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  }

  function dropOnSlot(event: React.DragEvent<HTMLElement>, index: number) {
    event.preventDefault();
    event.stopPropagation();
    const tokenId =
      drag?.tokenId ||
      event.dataTransfer.getData("application/x-hsk-token") ||
      event.dataTransfer.getData("text/plain") ||
      null;
    setDrag(null);
    setOverSlot(null);
    setOverBank(false);
    if (tokenId) placeToken(tokenId, index);
  }

  function dropOnBank(event: React.DragEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    const tokenId = drag?.tokenId;
    setDrag(null);
    setOverSlot(null);
    setOverBank(false);
    if (tokenId && drag?.from === "slot") removeToken(tokenId);
  }

  function handleSlotClick(tokenId: string | undefined) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (tokenId) removeToken(tokenId);
  }

  function handleSlotKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    tokenId: string | undefined,
    index: number,
  ) {
    if (!tokenId) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      moveToken(index, index - 1);
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      moveToken(index, index + 1);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      moveToken(index, 0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      moveToken(index, arranged.length - 1);
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      event.stopPropagation();
      removeToken(tokenId);
    }
  }

  if (total === 0) {
    return (
      <p className="text-xs text-text-muted">
        Soal ini belum memiliki potongan kata.
      </p>
    );
  }

  const slotGridClass =
    total <= 2
      ? "grid-cols-2"
      : total === 3
        ? "grid-cols-3"
        : total === 4
          ? "grid-cols-2 sm:grid-cols-4"
          : "grid-cols-3 sm:grid-cols-5";

  return (
    <div className="flex flex-col gap-4">
      <p id={helpId} className="text-xs text-text-muted">
        Seret kata ke kotak bernomor, atau ketuk kata untuk menaruhnya di kotak
        berikutnya. Ketuk kata di dalam kotak untuk mengembalikannya.
      </p>

      <div
        className={cn("grid gap-2", slotGridClass)}
        aria-describedby={helpId}
      >
        {Array.from({ length: total }, (_, index) => {
          const tokenId = arranged[index];
          const token = tokenId ? tokenById.get(tokenId) : undefined;
          const isOver = overSlot === index;
          return (
            <button
              key={index}
              type="button"
              disabled={disabled}
              tabIndex={token ? 0 : -1}
              draggable={Boolean(token) && !disabled}
              onClick={() => handleSlotClick(tokenId)}
              onKeyDown={(event) => handleSlotKeyDown(event, tokenId, index)}
              onDragStart={(event) => {
                if (token) startDrag(event, token.id, "slot");
              }}
              onDragEnd={endDrag}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setOverSlot(index);
              }}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(event.relatedTarget as Node | null)
                ) {
                  setOverSlot((current) => (current === index ? null : current));
                }
              }}
              onDrop={(event) => dropOnSlot(event, index)}
              title={
                token
                  ? "Seret untuk memindahkan, atau klik untuk mengembalikan"
                  : undefined
              }
              aria-label={
                token
                  ? `Kotak ${index + 1}: ${token.text}. Tekan untuk mengembalikan kata.`
                  : `Kotak ${index + 1} kosong`
              }
              className={cn(
                "relative flex h-12 min-w-0 items-center justify-center rounded-[3px] border px-2 pt-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                token
                  ? "border-primary bg-primary-subtle text-primary"
                  : "border-dashed border-border-strong bg-surface-muted",
                isOver &&
                  "border-primary bg-primary-subtle/60 ring-1 ring-primary",
                token && !disabled && "cursor-grab active:cursor-grabbing",
                disabled && "cursor-default opacity-70",
              )}
            >
              <span
                aria-hidden="true"
                className="absolute left-1.5 top-1 font-mono text-[10px] leading-none tabular opacity-50"
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              {token ? (
                <span className="flex flex-col items-center">
                  {token.translation ? (
                    <span className="max-w-full truncate text-sm font-medium text-primary" lang="en">
                      {token.translation}
                    </span>
                  ) : (
                    <span className="truncate font-cjk text-base" lang="zh-Hans">
                      {token.text}
                    </span>
                  )}
                  {!disabled ? (
                    <X
                      size={10}
                      strokeWidth={2.5}
                      aria-hidden="true"
                      className="absolute right-1 top-1 opacity-40"
                    />
                  ) : null}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {arranged.length > 0 && arranged.length < total ? (
        <p className="text-[11px] text-text-muted">
          Lengkapi semua kata agar susunan dianggap sebagai jawaban.
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium text-text">Pilihan kata</p>
        <div
          onDragOver={(event) => {
            if (drag?.from !== "slot") return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setOverBank(true);
          }}
          onDragLeave={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            ) {
              setOverBank(false);
            }
          }}
          onDrop={dropOnBank}
          className={cn(
            "flex min-h-14 flex-wrap items-center gap-2 rounded-[3px] border border-border bg-surface p-3 transition-colors",
            overBank && "border-primary bg-primary-subtle/40",
          )}
        >
          {remaining.length === 0 ? (
            <span className="text-xs text-text-muted">
              Semua kata sudah dipakai.
            </span>
          ) : (
            remaining.map((tokenId) => {
              const token = tokenById.get(tokenId);
              if (!token) return null;
              return (
                <button
                  key={tokenId}
                  type="button"
                  disabled={disabled}
                  draggable={!disabled}
                  onDragStart={(event) => startDrag(event, token.id, "bank")}
                  onDragEnd={endDrag}
                  onClick={() => {
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false;
                      return;
                    }
                    placeToken(token.id, arranged.length);
                  }}
                  title="Seret atau klik untuk menempatkan"
                  aria-label={`Tempatkan kata ${token.text}`}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-[3px] border border-border-strong bg-surface px-3 py-1.5 font-cjk text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    !disabled &&
                      "cursor-grab hover:border-primary hover:bg-primary-subtle hover:text-primary active:cursor-grabbing",
                    disabled && "cursor-default opacity-70",
                  )}
                  lang="zh-Hans"
                >
                  <GripVertical
                    size={12}
                    strokeWidth={1.5}
                    aria-hidden="true"
                    className="text-text-muted"
                  />
                  <span className="flex flex-col items-center">
                    {token.translation ? (
                      <span className="max-w-full truncate text-sm font-medium text-primary" lang="en">
                        {token.translation}
                      </span>
                    ) : (
                      <span className="font-cjk text-sm" lang="zh-Hans">
                        {token.text}
                      </span>
                    )}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {arranged.length > 0 && !disabled ? (
        <div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => commit([])}
          >
            Ulangi dari awal
          </Button>
        </div>
      ) : null}
    </div>
  );
}

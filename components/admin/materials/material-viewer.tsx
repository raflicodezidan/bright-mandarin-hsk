"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PdfPageCanvas } from "@/components/pdf/pdf-page-canvas";
import { usePdfDocument } from "@/components/pdf/use-pdf-document";

export function MaterialViewer({ src }: { src: string }) {
  const { pdf, loading, error, numPages } = usePdfDocument(src);
  const [page, setPage] = React.useState(1);
  const [pageInput, setPageInput] = React.useState("1");

  const total = numPages || 1;

  function goTo(next: number) {
    const clamped = Math.min(Math.max(1, next), total);
    setPage(clamped);
    setPageInput(String(clamped));
  }

  function submitPage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = Number(pageInput);
    goTo(Number.isFinite(parsed) ? parsed : page);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <p className="text-sm text-text-muted" aria-live="polite">
          {loading
            ? "Memuat dokumen…"
            : error
              ? "Dokumen tidak dapat dimuat."
              : `Halaman ${page} dari ${numPages}`}
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => goTo(page - 1)}
            disabled={loading || page <= 1}
            icon={<ChevronLeft size={15} strokeWidth={1.5} aria-hidden="true" />}
          >
            Sebelumnya
          </Button>
          <form onSubmit={submitPage} className="flex items-center gap-2">
            <label htmlFor="material-page" className="sr-only">
              Halaman
            </label>
            <input
              id="material-page"
              value={pageInput}
              onChange={(event) => setPageInput(event.target.value)}
              inputMode="numeric"
              className="h-9 w-14 rounded-[2px] border border-border bg-surface px-2 text-center font-mono text-sm tabular text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              disabled={loading}
            />
            <span className="text-xs text-text-muted">/ {total}</span>
          </form>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => goTo(page + 1)}
            disabled={loading || page >= total}
            icon={<ChevronRight size={15} strokeWidth={1.5} aria-hidden="true" />}
          >
            Berikutnya
          </Button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-accent">
          {error}
        </p>
      ) : (
        <PdfPageCanvas pdf={pdf} pageNumber={page} maxWidth={900} />
      )}
    </div>
  );
}

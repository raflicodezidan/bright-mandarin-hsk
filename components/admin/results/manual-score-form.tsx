"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { setManualScoreAction } from "@/app/admin/results/actions";

export function ManualScoreForm({
  attemptId,
  questionId,
  maxPoints,
  initialPoints,
}: {
  attemptId: string;
  questionId: string;
  maxPoints: number;
  initialPoints: number;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [points, setPoints] = React.useState(initialPoints);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await setManualScoreAction(attemptId, questionId, points);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast("Poin koreksi manual disimpan.");
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-1">
      <span className="text-xs text-text-muted">Poin manual</span>
      <Input
        type="number"
        min={0}
        max={maxPoints}
        value={points}
        onChange={(event) => setPoints(Number(event.target.value))}
        aria-label="Poin koreksi manual"
        className="w-16"
        disabled={pending}
      />
      <Button type="submit" size="sm" variant="secondary" loading={pending}>
        Simpan
      </Button>
      {error ? (
        <span className="text-xs font-medium text-accent" role="alert">
          {error}
        </span>
      ) : null}
    </form>
  );
}

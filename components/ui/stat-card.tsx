import { cn } from "@/lib/utils";

export type StatCardTone =
  | "neutral"
  | "primary"
  | "success"
  | "warning"
  | "accent";

const TONE_CLASS: Record<StatCardTone, string> = {
  neutral: "border-border bg-surface",
  primary: "border-[#C7C3B8] bg-[#E2DFD5]",
  success: "border-[#C5D8C9] bg-[#E6EFE8]",
  warning: "border-[#E0D1B7] bg-[#F3ECE0]",
  accent: "border-[#DEC4C0] bg-[#F2E6E4]",
};

export type StatCardProps = {
  label: string;
  value: string | number;
  hint?: string;
  tone?: StatCardTone;
};

export function StatCard({
  label,
  value,
  hint,
  tone = "neutral",
}: StatCardProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 rounded-[3px] border p-4 sm:p-5",
        TONE_CLASS[tone],
      )}
    >
      <p className="text-xs font-medium text-text-muted">{label}</p>
      <p className="font-mono text-stat font-semibold tabular text-text">
        {value}
      </p>
      {hint ? <p className="text-[11px] leading-4 text-text-muted">{hint}</p> : null}
    </div>
  );
}

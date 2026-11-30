"use client";

import * as React from "react";
import {
  BarChart3,
  BookOpen,
  Filter,
  Headphones,
  LineChart,
} from "lucide-react";
import { Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { TeacherMonitorData } from "@/app/admin/monitoring/page";

type ViewMode = "comparison" | "timeline";
type SectionFilter = "all" | "listening" | "reading";

const SECTION_LABEL: Record<SectionFilter, string> = {
  all: "Total",
  listening: "Listening",
  reading: "Reading",
};

export function OwnerAnalyticsChart({
  teachers,
}: {
  teachers: TeacherMonitorData[];
}) {
  const [mode, setMode] = React.useState<ViewMode>("comparison");
  const [selectedLevel, setSelectedLevel] = React.useState<string>("all");
  const [sectionFilter, setSectionFilter] = React.useState<SectionFilter>("all");

  const availableLevels = React.useMemo(() => {
    const levels = new Set<number>();
    for (const teacher of teachers) {
      for (const student of teacher.students) {
        for (const attempt of student.attempts) {
          levels.add(attempt.testLevel);
        }
      }
    }
    return Array.from(levels).sort((a, b) => a - b);
  }, [teachers]);

  const getAttemptPct = React.useCallback(
    (attempt: {
      percentage: number;
      listeningCorrect: number | null;
      listeningTotal: number | null;
      readingCorrect: number | null;
      readingTotal: number | null;
    }): number => {
      if (sectionFilter === "listening") {
        if (!attempt.listeningTotal || attempt.listeningTotal === 0) {
          return attempt.percentage;
        }
        return Math.round(
          ((attempt.listeningCorrect ?? 0) / attempt.listeningTotal) * 100,
        );
      }
      if (sectionFilter === "reading") {
        if (!attempt.readingTotal || attempt.readingTotal === 0) {
          return attempt.percentage;
        }
        return Math.round(
          ((attempt.readingCorrect ?? 0) / attempt.readingTotal) * 100,
        );
      }
      return attempt.percentage;
    },
    [sectionFilter],
  );

  const barData = React.useMemo(() => {
    return teachers.map((teacher) => {
      const studentAverages: number[] = [];
      let weakCount = 0;

      for (const student of teacher.students) {
        const matchingAttempts = student.attempts.filter((attempt) => {
          if (
            selectedLevel !== "all" &&
            String(attempt.testLevel) !== selectedLevel
          ) {
            return false;
          }
          return true;
        });

        if (matchingAttempts.length > 0) {
          const studentAvg =
            matchingAttempts.reduce(
              (sum, attempt) => sum + getAttemptPct(attempt),
              0,
            ) / matchingAttempts.length;

          studentAverages.push(studentAvg);
          if (studentAvg < 60) weakCount += 1;
        }
      }

      const avg =
        studentAverages.length > 0
          ? Math.round(
              studentAverages.reduce((sum, value) => sum + value, 0) /
                studentAverages.length,
            )
          : 0;

      return {
        id: teacher.id,
        name: teacher.fullName,
        username: teacher.username,
        studentCount: teacher.studentCount,
        testedStudentCount: studentAverages.length,
        avg,
        weakCount,
      };
    });
  }, [teachers, selectedLevel, getAttemptPct]);

  const timelineData = React.useMemo(() => {
    type AttemptPoint = {
      dateStr: string;
      timestamp: number;
      pct: number;
    };

    const allAttempts: AttemptPoint[] = [];

    for (const teacher of teachers) {
      for (const student of teacher.students) {
        for (const attempt of student.attempts) {
          if (!attempt.submittedAt) continue;
          if (
            selectedLevel !== "all" &&
            String(attempt.testLevel) !== selectedLevel
          ) {
            continue;
          }

          const date = new Date(attempt.submittedAt);
          const dateStr = date.toLocaleDateString("id-ID", {
            day: "2-digit",
            month: "short",
          });

          allAttempts.push({
            dateStr,
            timestamp: date.getTime(),
            pct: getAttemptPct(attempt),
          });
        }
      }
    }

    if (allAttempts.length === 0) return [];

    allAttempts.sort((a, b) => a.timestamp - b.timestamp);

    const grouped = new Map<
      string,
      { date: string; sum: number; count: number; timestamp: number }
    >();

    for (const item of allAttempts) {
      const entry = grouped.get(item.dateStr) ?? {
        date: item.dateStr,
        sum: 0,
        count: 0,
        timestamp: item.timestamp,
      };
      entry.sum += item.pct;
      entry.count += 1;
      grouped.set(item.dateStr, entry);
    }

    return Array.from(grouped.values()).map((group) => ({
      date: group.date,
      avg: Math.round(group.sum / group.count),
      count: group.count,
    }));
  }, [teachers, selectedLevel, getAttemptPct]);

  return (
    <div className="overflow-hidden rounded-[3px] border border-border bg-[#FFFFFF]">
      <div className="flex flex-col gap-4 border-b border-border px-4 py-4 sm:px-6 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-text">
            {mode === "comparison"
              ? "Perbandingan nilai antar guru"
              : "Tren nilai dari waktu ke waktu"}
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-text-muted">
            {mode === "comparison"
              ? "Bandingkan rata-rata capaian kelas tiap guru pada level dan bagian tes yang dipilih."
              : "Lihat pergerakan rata-rata nilai seluruh murid berdasarkan tanggal pengerjaan."}
          </p>
        </div>

        <div
          role="group"
          aria-label="Mode grafik"
          className="inline-flex self-start rounded-[2px] border border-border bg-surface p-0.5"
        >
          <button
            type="button"
            aria-pressed={mode === "comparison"}
            onClick={() => setMode("comparison")}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-[2px] px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
              mode === "comparison"
                ? "bg-[#FFFFFF] text-text"
                : "text-text-muted hover:text-text",
            )}
          >
            <BarChart3 size={14} strokeWidth={1.5} aria-hidden="true" />
            Perbandingan
          </button>
          <button
            type="button"
            aria-pressed={mode === "timeline"}
            onClick={() => setMode("timeline")}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-[2px] px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
              mode === "timeline"
                ? "bg-[#FFFFFF] text-text"
                : "text-text-muted hover:text-text",
            )}
          >
            <LineChart size={14} strokeWidth={1.5} aria-hidden="true" />
            Tren waktu
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3 border-b border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-2">
          <Filter size={14} className="text-text-muted" aria-hidden="true" />
          <label
            htmlFor="chart-level"
            className="whitespace-nowrap text-xs font-medium text-text"
          >
            Level HSK
          </label>
          <Select
            id="chart-level"
            value={selectedLevel}
            onChange={(event) => setSelectedLevel(event.target.value)}
            className="h-8 w-full max-w-40 shrink-0 py-0 pl-2 pr-7 text-xs"
          >
            <option value="all">Semua level</option>
            {availableLevels.map((level) => (
              <option key={level} value={String(level)}>
                HSK {level}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-text-muted">Bagian</span>
          <div
            role="group"
            aria-label="Filter bagian tes"
            className="inline-flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                { value: "all", label: "Total", icon: null },
                {
                  value: "listening",
                  label: "Listening",
                  icon: <Headphones size={12} strokeWidth={1.5} aria-hidden="true" />,
                },
                {
                  value: "reading",
                  label: "Reading",
                  icon: <BookOpen size={12} strokeWidth={1.5} aria-hidden="true" />,
                },
              ] as const
            ).map((item) => {
              const active = sectionFilter === item.value;
              const activeClass =
                item.value === "listening"
                  ? "border-[#1B5E3A] bg-[#1B5E3A] text-white"
                  : item.value === "reading"
                    ? "border-[#9E2A2B] bg-[#9E2A2B] text-white"
                    : "border-[#18181B] bg-[#18181B] text-white";

              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSectionFilter(item.value)}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-[2px] border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    active
                      ? activeClass
                      : "border-border bg-[#FFFFFF] text-text-muted hover:bg-surface-muted",
                  )}
                >
                  {item.icon}
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="px-4 py-5 sm:px-6">
        {mode === "comparison" ? (
          <TeacherBarComparison data={barData} sectionFilter={sectionFilter} />
        ) : (
          <TimelineLineChart data={timelineData} sectionFilter={sectionFilter} />
        )}
      </div>
    </div>
  );
}

function TeacherBarComparison({
  data,
  sectionFilter,
}: {
  data: Array<{
    id: string;
    name: string;
    username: string;
    studentCount: number;
    testedStudentCount: number;
    avg: number;
    weakCount: number;
  }>;
  sectionFilter: SectionFilter;
}) {
  if (data.length === 0 || data.every((item) => item.testedStudentCount === 0)) {
    return (
      <div className="flex h-56 items-center justify-center rounded-[2px] border border-dashed border-border bg-surface px-4 text-center text-xs text-text-muted">
        Belum ada data pengerjaan tes pada level dan bagian yang dipilih.
      </div>
    );
  }

  const width = 720;
  const height = 260;
  const paddingLeft = 48;
  const paddingRight = 24;
  const paddingTop = 28;
  const paddingBottom = 48;
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;

  return (
    <div className="flex flex-col gap-4">
      <div className="w-full overflow-x-auto">
        <div className="min-w-[560px]">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-64 w-full"
            role="img"
            aria-label={`Grafik batang rata-rata nilai per guru, bagian ${SECTION_LABEL[sectionFilter]}`}
          >
            {[0, 20, 40, 60, 80, 100].map((value) => {
              const y = paddingTop + chartHeight - (value / 100) * chartHeight;
              return (
                <g key={value}>
                  <line
                    x1={paddingLeft}
                    y1={y}
                    x2={width - paddingRight}
                    y2={y}
                    stroke="#DCD9D0"
                    strokeDasharray={value === 0 ? "0" : "3 3"}
                    strokeWidth={1}
                  />
                  <text
                    x={paddingLeft - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-[#52525B] font-mono text-[10px] tabular"
                  >
                    {value}%
                  </text>
                </g>
              );
            })}

            <line
              x1={paddingLeft}
              y1={paddingTop + chartHeight - 0.6 * chartHeight}
              x2={width - paddingRight}
              y2={paddingTop + chartHeight - 0.6 * chartHeight}
              stroke="#52525B"
              strokeDasharray="4 4"
              strokeWidth={1.5}
            />
            <text
              x={width - paddingRight}
              y={paddingTop + chartHeight - 0.6 * chartHeight - 6}
              textAnchor="end"
              className="fill-[#52525B] font-mono text-[10px] font-semibold"
            >
              Standar 60%
            </text>

            {data.map((item, index) => {
              const slotWidth = chartWidth / data.length;
              const barWidth = Math.min(56, slotWidth * 0.5);
              const x =
                paddingLeft + index * slotWidth + (slotWidth - barWidth) / 2;
              const barHeight = (item.avg / 100) * chartHeight;
              const y = paddingTop + chartHeight - barHeight;

              const fillColor =
                item.avg >= 75
                  ? "#1B5E3A"
                  : item.avg >= 60
                    ? "#D97706"
                    : "#A62626";

              const displayName =
                item.name.length > 18
                  ? `${item.name.slice(0, 17)}…`
                  : item.name;

              return (
                <g key={item.id}>
                  <text
                    x={x + barWidth / 2}
                    y={y - 8}
                    textAnchor="middle"
                    className="fill-[#18181B] font-mono text-xs font-semibold tabular"
                  >
                    {item.avg}%
                  </text>

                  <rect
                    x={x}
                    y={y}
                    width={barWidth}
                    height={barHeight}
                    rx={2}
                    fill={fillColor}
                  />

                  <text
                    x={x + barWidth / 2}
                    y={height - 26}
                    textAnchor="middle"
                    className="fill-[#18181B] text-xs font-medium"
                  >
                    {displayName}
                  </text>
                  <text
                    x={x + barWidth / 2}
                    y={height - 12}
                    textAnchor="middle"
                    className="fill-[#52525B] font-mono text-[10px]"
                  >
                    {item.testedStudentCount} murid ternilai
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <div className="flex flex-wrap items-center gap-4 text-xs text-text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[1px] bg-[#1B5E3A]" aria-hidden="true" />
            Tinggi (75% ke atas)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[1px] bg-[#D97706]" aria-hidden="true" />
            Sedang (60–74%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[1px] bg-[#A62626]" aria-hidden="true" />
            Perlu perhatian (di bawah 60%)
          </span>
        </div>
        <span className="text-[11px] text-text-muted">
          Bagian: <strong className="font-semibold text-text">{SECTION_LABEL[sectionFilter]}</strong>
        </span>
      </div>
    </div>
  );
}

function TimelineLineChart({
  data,
  sectionFilter,
}: {
  data: Array<{ date: string; avg: number; count: number }>;
  sectionFilter: SectionFilter;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-[2px] border border-dashed border-border bg-surface px-4 text-center text-xs text-text-muted">
        Belum ada riwayat pengerjaan tes pada level dan bagian yang dipilih.
      </div>
    );
  }

  const width = 720;
  const height = 260;
  const paddingLeft = 48;
  const paddingRight = 24;
  const paddingTop = 28;
  const paddingBottom = 48;
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;

  const lineColor =
    sectionFilter === "listening"
      ? "#1B5E3A"
      : sectionFilter === "reading"
        ? "#9E2A2B"
        : "#18181B";

  const points = data.map((item, index) => {
    const x =
      data.length === 1
        ? paddingLeft + chartWidth / 2
        : paddingLeft + (index / (data.length - 1)) * chartWidth;
    const y = paddingTop + chartHeight - (item.avg / 100) * chartHeight;
    return { ...item, x, y };
  });

  const pathD = points.reduce((acc, point, index) => {
    return index === 0
      ? `M ${point.x} ${point.y}`
      : `${acc} L ${point.x} ${point.y}`;
  }, "");

  const areaD =
    points.length > 1
      ? `${pathD} L ${points[points.length - 1].x} ${
          paddingTop + chartHeight
        } L ${points[0].x} ${paddingTop + chartHeight} Z`
      : "";

  const labelStep = Math.max(1, Math.ceil(points.length / 8));

  return (
    <div className="flex flex-col gap-4">
      <div className="w-full overflow-x-auto">
        <div className="min-w-[560px]">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-64 w-full"
            role="img"
            aria-label={`Grafik garis tren rata-rata nilai, bagian ${SECTION_LABEL[sectionFilter]}`}
          >
            {[0, 20, 40, 60, 80, 100].map((value) => {
              const y = paddingTop + chartHeight - (value / 100) * chartHeight;
              return (
                <g key={value}>
                  <line
                    x1={paddingLeft}
                    y1={y}
                    x2={width - paddingRight}
                    y2={y}
                    stroke="#DCD9D0"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                  <text
                    x={paddingLeft - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-[#52525B] font-mono text-[10px] tabular"
                  >
                    {value}%
                  </text>
                </g>
              );
            })}

            <line
              x1={paddingLeft}
              y1={paddingTop + chartHeight - 0.6 * chartHeight}
              x2={width - paddingRight}
              y2={paddingTop + chartHeight - 0.6 * chartHeight}
              stroke="#52525B"
              strokeDasharray="4 4"
              strokeWidth={1.5}
            />

            {areaD ? (
              <path d={areaD} fill={lineColor} fillOpacity={0.05} />
            ) : null}

            {points.length > 1 ? (
              <path
                d={pathD}
                fill="none"
                stroke={lineColor}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}

            {points.map((point, index) => {
              const showValue =
                points.length <= 8 ||
                index === 0 ||
                index === points.length - 1 ||
                index % labelStep === 0;
              const isFirst = index === 0;
              const isLast = index === points.length - 1;
              const labelAnchor =
                points.length === 1
                  ? "middle"
                  : isFirst
                    ? "start"
                    : isLast
                      ? "end"
                      : "middle";
              const labelX =
                points.length === 1
                  ? point.x
                  : isFirst
                    ? point.x + 5
                    : isLast
                      ? point.x - 5
                      : point.x;

              return (
                <g key={`${point.date}-${index}`}>
                  {showValue ? (
                    <text
                      x={labelX}
                      y={point.y - 10}
                      textAnchor={labelAnchor}
                      className="fill-[#18181B] font-mono text-[10px] font-semibold tabular"
                    >
                      {point.avg}%
                    </text>
                  ) : null}

                  <circle
                    cx={point.x}
                    cy={point.y}
                    r={index === points.length - 1 ? 4.5 : 3.5}
                    fill={point.avg >= 60 ? "#1B5E3A" : "#A62626"}
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                  />

                  {index % labelStep === 0 || index === points.length - 1 ? (
                    <text
                      x={point.x}
                      y={height - 24}
                      textAnchor="middle"
                      className="fill-[#18181B] font-mono text-[10px]"
                    >
                      {point.date}
                    </text>
                  ) : null}
                  {index % labelStep === 0 || index === points.length - 1 ? (
                    <text
                      x={point.x}
                      y={height - 10}
                      textAnchor="middle"
                      className="fill-[#52525B] font-mono text-[9px]"
                    >
                      {point.count} tes
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-xs text-text-muted">
        <span>
          Rata-rata nilai <strong className="font-semibold text-text">{SECTION_LABEL[sectionFilter]}</strong>{" "}
          dari seluruh pengerjaan yang dinilai.
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-[#52525B]" aria-hidden="true" />
          Standar kelulusan minimum 60%
        </span>
      </div>
    </div>
  );
}

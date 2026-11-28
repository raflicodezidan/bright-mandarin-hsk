"use client";

import * as React from "react";
import { BarChart3, LineChart, Filter, Headphones, BookOpen } from "lucide-react";
import { Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { TeacherMonitorData } from "@/app/admin/monitoring/page";

type ViewMode = "comparison" | "timeline";
type SectionFilter = "all" | "listening" | "reading";

export function OwnerAnalyticsChart({
  teachers,
}: {
  teachers: TeacherMonitorData[];
}) {
  const [mode, setMode] = React.useState<ViewMode>("comparison");
  const [selectedLevel, setSelectedLevel] = React.useState<string>("all");
  const [sectionFilter, setSectionFilter] = React.useState<SectionFilter>("all");

  // Ambil daftar level HSK unik yang ada di data
  const availableLevels = React.useMemo(() => {
    const levels = new Set<number>();
    for (const t of teachers) {
      for (const s of t.students) {
        for (const att of s.attempts) {
          levels.add(att.testLevel);
        }
      }
    }
    return Array.from(levels).sort((a, b) => a - b);
  }, [teachers]);

  // Helper untuk menghitung persentase attempt berdasarkan filter section
  const getAttemptPct = React.useCallback(
    (att: {
      percentage: number;
      listeningCorrect: number | null;
      listeningTotal: number | null;
      readingCorrect: number | null;
      readingTotal: number | null;
    }): number => {
      if (sectionFilter === "listening") {
        if (!att.listeningTotal || att.listeningTotal === 0) return att.percentage;
        return Math.round(((att.listeningCorrect ?? 0) / att.listeningTotal) * 100);
      }
      if (sectionFilter === "reading") {
        if (!att.readingTotal || att.readingTotal === 0) return att.percentage;
        return Math.round(((att.readingCorrect ?? 0) / att.readingTotal) * 100);
      }
      return att.percentage;
    },
    [sectionFilter],
  );

  // 1. Data untuk Mode Perbandingan Guru (Bar Chart) terfilter
  const barData = React.useMemo(() => {
    return teachers.map((t) => {
      // Kumpulkan attempt murid guru ini yang cocok dengan filter level
      const matchingAttempts: number[] = [];
      let weakCount = 0;

      for (const s of t.students) {
        const studentLevelAttempts = s.attempts.filter((att) => {
          if (selectedLevel !== "all" && String(att.testLevel) !== selectedLevel) {
            return false;
          }
          return true;
        });

        if (studentLevelAttempts.length > 0) {
          const studentAvg =
            studentLevelAttempts.reduce((sum, att) => sum + getAttemptPct(att), 0) /
            studentLevelAttempts.length;

          matchingAttempts.push(studentAvg);
          if (studentAvg < 60) weakCount++;
        }
      }

      const avg =
        matchingAttempts.length > 0
          ? Math.round(
              matchingAttempts.reduce((a, b) => a + b, 0) / matchingAttempts.length,
            )
          : 0;

      return {
        id: t.id,
        name: t.fullName,
        username: t.username,
        studentCount: t.studentCount,
        testedStudentCount: matchingAttempts.length,
        avg,
        weakCount,
      };
    });
  }, [teachers, selectedLevel, getAttemptPct]);

  // 2. Data untuk Mode Tren Waktu Keseluruhan (Timeline Line Chart) terfilter
  const timelineData = React.useMemo(() => {
    type AttemptPoint = {
      dateStr: string;
      timestamp: number;
      pct: number;
    };

    const allAttempts: AttemptPoint[] = [];

    for (const t of teachers) {
      for (const s of t.students) {
        for (const att of s.attempts) {
          if (!att.submittedAt) continue;
          if (selectedLevel !== "all" && String(att.testLevel) !== selectedLevel) {
            continue;
          }

          const d = new Date(att.submittedAt);
          const dateStr = d.toLocaleDateString("id-ID", {
            day: "2-digit",
            month: "short",
          });

          allAttempts.push({
            dateStr,
            timestamp: d.getTime(),
            pct: getAttemptPct(att),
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

    return Array.from(grouped.values()).map((g) => ({
      date: g.date,
      avg: Math.round(g.sum / g.count),
      count: g.count,
    }));
  }, [teachers, selectedLevel, getAttemptPct]);

  return (
    <div className="rounded-[3px] border border-[#DCD9D0] bg-[#FFFFFF] p-5">
      {/* Header Grafik & Baris Kontrol / Filter */}
      <div className="mb-6 flex flex-col gap-4 border-b border-[#DCD9D0] pb-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#18181B]">
              {mode === "comparison"
                ? "Perbandingan Rata-rata Nilai Antar Guru"
                : "Tren Perkembangan Nilai Keseluruhan Murid"}
            </h2>
            <p className="text-xs text-[#71717A]">
              {mode === "comparison"
                ? "Komparasi capaian kelas tiap guru secara berdampingan."
                : "Pergerakan performa hasil ujian seluruh murid dari waktu ke waktu."}
            </p>
          </div>

          {/* Tab Switcher Mode */}
          <div className="inline-flex self-start rounded-[2px] border border-[#DCD9D0] bg-[#F4F3EF] p-0.5 sm:self-auto">
            <button
              type="button"
              onClick={() => setMode("comparison")}
              className={cn(
                "flex items-center gap-1.5 rounded-[2px] px-3 py-1.5 text-xs font-medium transition-colors",
                mode === "comparison"
                  ? "bg-[#FFFFFF] text-[#18181B] shadow-xs"
                  : "text-[#52525B] hover:text-[#18181B]",
              )}
            >
              <BarChart3 size={14} strokeWidth={1.75} />
              Perbandingan Guru
            </button>
            <button
              type="button"
              onClick={() => setMode("timeline")}
              className={cn(
                "flex items-center gap-1.5 rounded-[2px] px-3 py-1.5 text-xs font-medium transition-colors",
                mode === "timeline"
                  ? "bg-[#FFFFFF] text-[#18181B] shadow-xs"
                  : "text-[#52525B] hover:text-[#18181B]",
              )}
            >
              <LineChart size={14} strokeWidth={1.75} />
              Tren Waktu
            </button>
          </div>
        </div>

        {/* Baris Filter: Level HSK & Breakdown Bagian (Listening vs Reading) */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[2px] border border-[#DCD9D0] bg-[#F8F7F3] px-3 py-2">
          {/* Filter Level HSK */}
          <div className="flex items-center gap-2">
            <Filter size={13} className="text-[#52525B]" />
            <span className="text-xs font-medium text-[#18181B]">Level HSK:</span>
            <Select
              value={selectedLevel}
              onChange={(e) => setSelectedLevel(e.target.value)}
              className="h-8 text-xs py-0 pl-2 pr-7 bg-[#FFFFFF]"
            >
              <option value="all">Semua Level</option>
              {availableLevels.map((lvl) => (
                <option key={lvl} value={String(lvl)}>
                  HSK {lvl}
                </option>
              ))}
            </Select>
          </div>

          {/* Breakdown Listening vs Reading vs Gabungan */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-[#71717A] mr-1">Bagian:</span>
            <button
              type="button"
              onClick={() => setSectionFilter("all")}
              className={cn(
                "rounded-[2px] border px-2.5 py-1 text-xs font-medium transition-colors",
                sectionFilter === "all"
                  ? "border-[#18181B] bg-[#18181B] text-[#FFFFFF]"
                  : "border-[#DCD9D0] bg-[#FFFFFF] text-[#52525B] hover:bg-[#F4F3EF]",
              )}
            >
              Total Skor
            </button>
            <button
              type="button"
              onClick={() => setSectionFilter("listening")}
              className={cn(
                "flex items-center gap-1 rounded-[2px] border px-2.5 py-1 text-xs font-medium transition-colors",
                sectionFilter === "listening"
                  ? "border-[#1B5E3A] bg-[#1B5E3A] text-[#FFFFFF]"
                  : "border-[#DCD9D0] bg-[#FFFFFF] text-[#52525B] hover:bg-[#F4F3EF]",
              )}
            >
              <Headphones size={12} />
              Listening
            </button>
            <button
              type="button"
              onClick={() => setSectionFilter("reading")}
              className={cn(
                "flex items-center gap-1 rounded-[2px] border px-2.5 py-1 text-xs font-medium transition-colors",
                sectionFilter === "reading"
                  ? "border-[#2563EB] bg-[#2563EB] text-[#FFFFFF]"
                  : "border-[#DCD9D0] bg-[#FFFFFF] text-[#52525B] hover:bg-[#F4F3EF]",
              )}
            >
              <BookOpen size={12} />
              Reading
            </button>
          </div>
        </div>
      </div>

      {/* Render Grafik Sesuai Mode */}
      {mode === "comparison" ? (
        <TeacherBarComparison data={barData} sectionFilter={sectionFilter} />
      ) : (
        <TimelineLineChart data={timelineData} sectionFilter={sectionFilter} />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Grafik Batang Perbandingan Guru (SVG)
// ─────────────────────────────────────────────────────────────────────────────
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
  if (data.length === 0 || data.every((d) => d.testedStudentCount === 0)) {
    return (
      <div className="flex h-48 items-center justify-center text-xs text-[#71717A]">
        Tidak ada data pengerjaan tes pada kriteria filter ini.
      </div>
    );
  }

  const height = 240;
  const paddingBottom = 40;
  const paddingTop = 30;
  const chartHeight = height - paddingBottom - paddingTop;

  return (
    <div className="flex flex-col gap-4">
      {/* Visual Chart */}
      <div className="relative w-full overflow-x-auto">
        <div className="min-w-[500px]">
          <svg viewBox="0 0 700 240" className="w-full h-60">
            {/* Garis Grid Y */}
            {[0, 25, 50, 75, 100].map((val) => {
              const y = paddingTop + chartHeight - (val / 100) * chartHeight;
              return (
                <g key={val}>
                  <line
                    x1="45"
                    y1={y}
                    x2="690"
                    y2={y}
                    stroke="#DCD9D0"
                    strokeDasharray={val === 60 ? "0" : "3 3"}
                    strokeWidth={val === 60 ? 1.5 : 1}
                  />
                  <text
                    x="35"
                    y={y + 3}
                    textAnchor="end"
                    className="font-mono text-[10px] fill-[#71717A] tabular"
                  >
                    {val}%
                  </text>
                </g>
              );
            })}

            {/* Garis batas kelulusan 60% */}
            <line
              x1="45"
              y1={paddingTop + chartHeight - 0.6 * chartHeight}
              x2="690"
              y2={paddingTop + chartHeight - 0.6 * chartHeight}
              stroke="#D97706"
              strokeWidth={1.5}
            />
            <text
              x="690"
              y={paddingTop + chartHeight - 0.6 * chartHeight - 4}
              textAnchor="end"
              className="font-mono text-[10px] font-semibold fill-[#D97706]"
            >
              Standar 60%
            </text>

            {/* Batang per Guru */}
            {data.map((item, idx) => {
              const totalItems = data.length;
              const slotWidth = (690 - 60) / totalItems;
              const barWidth = Math.min(60, slotWidth * 0.55);
              const x = 60 + idx * slotWidth + (slotWidth - barWidth) / 2;
              const barH = (item.avg / 100) * chartHeight;
              const y = paddingTop + chartHeight - barH;

              const isGood = item.avg >= 75;
              const isMedium = item.avg >= 60 && item.avg < 75;
              const fillColor = isGood
                ? "#1B5E3A"
                : isMedium
                  ? "#D97706"
                  : "#A62626";

              return (
                <g key={item.id} className="group cursor-default">
                  <text
                    x={x + barWidth / 2}
                    y={y - 8}
                    textAnchor="middle"
                    className="font-mono text-xs font-bold fill-[#18181B] tabular"
                  >
                    {item.avg}%
                  </text>

                  <rect
                    x={x}
                    y={y}
                    width={barWidth}
                    height={barH}
                    rx="2"
                    fill={fillColor}
                    className="transition-all hover:opacity-90"
                  />

                  <text
                    x={x + barWidth / 2}
                    y={height - 18}
                    textAnchor="middle"
                    className="text-xs font-medium fill-[#18181B]"
                  >
                    {item.name.length > 15
                      ? item.name.slice(0, 13) + "…"
                      : item.name}
                  </text>
                  <text
                    x={x + barWidth / 2}
                    y={height - 4}
                    textAnchor="middle"
                    className="font-mono text-[10px] fill-[#71717A]"
                  >
                    {item.testedStudentCount} murid ternilai
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Legenda Keterangan */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#DCD9D0] pt-3 text-xs text-[#52525B]">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[2px] bg-[#1B5E3A]" />
            <span>Tinggi (≥75%)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[2px] bg-[#D97706]" />
            <span>Sedang (60–74%)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[2px] bg-[#A62626]" />
            <span>Perlu Perhatian (&lt;60%)</span>
          </div>
        </div>
        <span className="font-mono text-[11px] text-[#71717A]">
          * Menampilkan data bagian:{" "}
          <strong className="text-[#18181B]">
            {sectionFilter === "all"
              ? "Keseluruhan (Total)"
              : sectionFilter === "listening"
                ? "Listening"
                : "Reading"}
          </strong>
        </span>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Grafik Garis Tren Waktu Keseluruhan (Timeline SVG)
// ─────────────────────────────────────────────────────────────────────────────
function TimelineLineChart({
  data,
  sectionFilter,
}: {
  data: Array<{ date: string; avg: number; count: number }>;
  sectionFilter: SectionFilter;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-xs text-[#71717A]">
        Belum ada riwayat pengerjaan tes yang cocok dengan kriteria filter.
      </div>
    );
  }

  const height = 240;
  const paddingBottom = 40;
  const paddingTop = 30;
  const paddingLeft = 45;
  const paddingRight = 30;
  const chartWidth = 700 - paddingLeft - paddingRight;
  const chartHeight = height - paddingBottom - paddingTop;

  const points = data.map((d, i) => {
    const x =
      data.length === 1
        ? paddingLeft + chartWidth / 2
        : paddingLeft + (i / (data.length - 1)) * chartWidth;
    const y = paddingTop + chartHeight - (d.avg / 100) * chartHeight;
    return { ...d, x, y };
  });

  const pathD = points.reduce((acc, pt, i) => {
    return i === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`;
  }, "");

  const areaD =
    points.length > 1
      ? `${pathD} L ${points[points.length - 1].x} ${paddingTop + chartHeight} L ${points[0].x} ${paddingTop + chartHeight} Z`
      : "";

  return (
    <div className="flex flex-col gap-4">
      <div className="relative w-full overflow-x-auto">
        <div className="min-w-[500px]">
          <svg viewBox="0 0 700 240" className="w-full h-60">
            {/* Grid Horizontal */}
            {[0, 25, 50, 75, 100].map((val) => {
              const y = paddingTop + chartHeight - (val / 100) * chartHeight;
              return (
                <g key={val}>
                  <line
                    x1={paddingLeft}
                    y1={y}
                    x2={700 - paddingRight}
                    y2={y}
                    stroke="#DCD9D0"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                  <text
                    x={paddingLeft - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="font-mono text-[10px] fill-[#71717A] tabular"
                  >
                    {val}%
                  </text>
                </g>
              );
            })}

            {/* Garis Standar 60% */}
            <line
              x1={paddingLeft}
              y1={paddingTop + chartHeight - 0.6 * chartHeight}
              x2={700 - paddingRight}
              y2={paddingTop + chartHeight - 0.6 * chartHeight}
              stroke="#D97706"
              strokeDasharray="2 2"
              strokeWidth={1.5}
            />

            {/* Area Fill */}
            {areaD && (
              <path d={areaD} fill="#18181B" fillOpacity="0.04" />
            )}

            {/* Garis Tren */}
            {points.length > 1 && (
              <path
                d={pathD}
                fill="none"
                stroke={
                  sectionFilter === "listening"
                    ? "#1B5E3A"
                    : sectionFilter === "reading"
                      ? "#2563EB"
                      : "#18181B"
                }
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Titik Point & Label Nilai */}
            {points.map((pt, idx) => (
              <g key={idx}>
                <text
                  x={pt.x}
                  y={pt.y - 10}
                  textAnchor="middle"
                  className="font-mono text-[11px] font-bold fill-[#18181B] tabular"
                >
                  {pt.avg}%
                </text>

                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={4.5}
                  className={cn(
                    pt.avg >= 60 ? "fill-[#1B5E3A]" : "fill-[#A62626]",
                  )}
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />

                <text
                  x={pt.x}
                  y={height - 18}
                  textAnchor="middle"
                  className="font-mono text-[11px] fill-[#18181B]"
                >
                  {pt.date}
                </text>
                <text
                  x={pt.x}
                  y={height - 4}
                  textAnchor="middle"
                  className="font-mono text-[9px] fill-[#71717A]"
                >
                  ({pt.count} tes)
                </text>
              </g>
            ))}
          </svg>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between border-t border-[#DCD9D0] pt-3 text-xs text-[#52525B]">
        <span>
          Menampilkan tren rata-rata nilai{" "}
          <strong>
            {sectionFilter === "all"
              ? "Total"
              : sectionFilter === "listening"
                ? "Listening"
                : "Reading"}
          </strong>{" "}
          dari pengerjaan tes murid.
        </span>
        <span className="font-mono text-[11px] text-[#71717A]">
          Garis putus-putus jingga = Batas kelulusan minimum (60%)
        </span>
      </div>
    </div>
  );
}

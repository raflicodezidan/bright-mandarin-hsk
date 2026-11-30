"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Headphones,
  Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { UserAvatar } from "@/components/ui/user-avatar";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  StudentAttemptSummary,
  StudentMonitorData,
  TeacherMonitorData,
} from "@/app/admin/monitoring/page";

type ScoreTone = "success" | "warning" | "accent";
type TeacherFilter = "all" | "attention";
type TeacherSort = "name" | "attention";

const SCORE_TEXT: Record<ScoreTone, string> = {
  success: "text-[#1B5E3A]",
  warning: "text-[#D97706]",
  accent: "text-[#A62626]",
};

const SCORE_BG: Record<ScoreTone, string> = {
  success: "bg-[#1B5E3A]",
  warning: "bg-[#D97706]",
  accent: "bg-[#A62626]",
};

function scoreTone(percentage: number): ScoreTone {
  if (percentage >= 75) return "success";
  if (percentage >= 60) return "warning";
  return "accent";
}

function ScoreMeter({
  percentage,
  align = "start",
}: {
  percentage: number;
  align?: "start" | "end";
}) {
  const tone = scoreTone(percentage);

  return (
    <div
      className={cn(
        "flex items-center gap-2",
        align === "end" && "justify-end",
      )}
    >
      <div
        className="h-1.5 w-14 overflow-hidden rounded-[1px] bg-surface-muted"
        aria-hidden="true"
      >
        <div
          className={cn("h-full rounded-[1px]", SCORE_BG[tone])}
          style={{ width: `${Math.min(100, Math.max(0, percentage))}%` }}
        />
      </div>
      <span
        className={cn(
          "font-mono text-xs font-semibold tabular",
          SCORE_TEXT[tone],
        )}
      >
        {percentage}%
      </span>
    </div>
  );
}

function ScoreSparkline({ attempts }: { attempts: StudentAttemptSummary[] }) {
  if (attempts.length === 0) {
    return <span className="text-xs text-text-muted">Belum ada data</span>;
  }

  const chronological = [...attempts].reverse();
  const width = 132;
  const height = 34;
  const paddingX = 6;
  const paddingY = 5;

  const points = chronological.map((attempt, index) => {
    const x =
      chronological.length === 1
        ? width / 2
        : paddingX +
          (index / (chronological.length - 1)) * (width - 2 * paddingX);
    const y =
      height -
      paddingY -
      (attempt.percentage / 100) * (height - 2 * paddingY);
    return { x, y, percentage: attempt.percentage };
  });

  const pathD = points.reduce((acc, point, index) => {
    return index === 0
      ? `M ${point.x} ${point.y}`
      : `${acc} L ${point.x} ${point.y}`;
  }, "");

  return (
    <div className="flex items-center gap-2">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Tren ${attempts.length} tes terakhir`}
        className="shrink-0 rounded-[2px] border border-border bg-surface"
      >
        <line
          x1={paddingX}
          y1={height - paddingY - 0.6 * (height - 2 * paddingY)}
          x2={width - paddingX}
          y2={height - paddingY - 0.6 * (height - 2 * paddingY)}
          stroke="#DCD9D0"
          strokeDasharray="2 2"
          strokeWidth={1}
        />

        {points.length > 1 ? (
          <path
            d={pathD}
            fill="none"
            stroke="#18181B"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {points.map((point, index) => (
          <circle
            key={`${point.x}-${index}`}
            cx={point.x}
            cy={point.y}
            r={index === points.length - 1 ? 2.75 : 2}
            fill={point.percentage >= 60 ? "#1B5E3A" : "#A62626"}
            stroke="#FFFFFF"
            strokeWidth={0.75}
          />
        ))}
      </svg>
      <span className="whitespace-nowrap font-mono text-[10px] text-text-muted">
        {attempts.length} tes
      </span>
    </div>
  );
}

function SectionScore({
  icon,
  percentage,
}: {
  icon: React.ReactNode;
  percentage: number | null;
}) {
  if (percentage === null) {
    return <span className="font-mono text-xs text-text-muted">-</span>;
  }

  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <span className="text-text-muted" aria-hidden="true">
        {icon}
      </span>
      <span
        className={cn(
          "font-mono text-[11px] font-semibold tabular",
          percentage >= 60 ? "text-text" : "text-[#A62626]",
        )}
      >
        {percentage}%
      </span>
    </span>
  );
}

function StudentRowView({ student }: { student: StudentMonitorData }) {
  const [expanded, setExpanded] = React.useState(false);

  return (
    <div className="border-b border-border last:border-b-0">
      <div className="grid grid-cols-1 gap-3 px-4 py-3 transition-colors hover:bg-surface sm:grid-cols-2 md:grid-cols-[minmax(0,1.6fr)_176px_120px_120px_auto] md:items-center md:gap-4 md:px-6">
        <div className="flex min-w-0 items-center gap-3 sm:col-span-2 md:col-span-1">
          <UserAvatar
            name={student.fullName}
            avatarPath={student.avatarPath}
            size="sm"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-medium text-text">
                {student.fullName}
              </span>
              {!student.isActive ? <Badge tone="muted">Nonaktif</Badge> : null}
            </div>
            <p className="truncate font-mono text-[11px] text-text-muted">
              @{student.username} · {student.completedAttemptsCount} tes selesai
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-[11px] text-text-muted md:hidden">
            Tren nilai
          </span>
          <ScoreSparkline attempts={student.attempts} />
        </div>

        <div className="flex items-center justify-between gap-2 md:flex-col md:items-start md:gap-1">
          <span className="text-[11px] text-text-muted md:hidden">
            Rata-rata
          </span>
          {student.averageScore !== null ? (
            <ScoreMeter percentage={student.averageScore} />
          ) : (
            <span className="font-mono text-xs text-text-muted">-</span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 md:flex-col md:items-start md:gap-1">
          <span className="text-[11px] text-text-muted md:hidden">
            Nilai terakhir
          </span>
          {student.latestScore !== null ? (
            <ScoreMeter percentage={student.latestScore} />
          ) : (
            <span className="font-mono text-xs text-text-muted">-</span>
          )}
        </div>

        <div className="flex items-center justify-start sm:col-span-2 md:col-span-1 md:justify-end">
          {student.attempts.length > 0 ? (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
              className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-border bg-[#FFFFFF] px-2.5 text-xs font-medium text-text transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span>{expanded ? "Tutup" : "Riwayat"}</span>
              {expanded ? (
                <ChevronDown size={13} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <ChevronRight size={13} strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>
          ) : (
            <span className="text-xs text-text-muted">Belum ada tes</span>
          )}
        </div>
      </div>

      {expanded && student.attempts.length > 0 ? (
        <div className="border-t border-border bg-surface px-4 py-4 lg:px-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-text">
              Riwayat pengerjaan
            </p>
            <span className="text-[11px] text-text-muted">
              {student.attempts.length} tes dinilai
            </span>
          </div>

          <div className="overflow-x-auto rounded-[2px] border border-border bg-[#FFFFFF]">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-surface-muted text-[11px] font-medium text-text-muted">
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Tes
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Tanggal
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Listening
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Reading
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Skor
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {student.attempts.map((attempt) => {
                  const listeningPct =
                    attempt.listeningTotal && attempt.listeningTotal > 0
                      ? Math.round(
                          ((attempt.listeningCorrect ?? 0) /
                            attempt.listeningTotal) *
                            100,
                        )
                      : null;
                  const readingPct =
                    attempt.readingTotal && attempt.readingTotal > 0
                      ? Math.round(
                          ((attempt.readingCorrect ?? 0) /
                            attempt.readingTotal) *
                            100,
                        )
                      : null;

                  return (
                    <React.Fragment key={attempt.id}>
                      <tr className="align-middle transition-colors hover:bg-surface">
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-text">
                              {attempt.testTitle}
                            </span>
                            <Badge tone="neutral">
                              HSK {attempt.testLevel}
                            </Badge>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] text-text-muted">
                          {attempt.submittedAt
                            ? formatDateTime(attempt.submittedAt)
                            : "-"}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <SectionScore
                            icon={
                              <Headphones
                                size={12}
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                            }
                            percentage={listeningPct}
                          />
                        </td>
                        <td className="px-3 py-3 text-right">
                          <SectionScore
                            icon={
                              <BookOpen
                                size={12}
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                            }
                            percentage={readingPct}
                          />
                        </td>
                        <td className="px-3 py-3">
                          <ScoreMeter
                            percentage={attempt.percentage}
                            align="end"
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right">
                          <Link
                            href={`/admin/results/${attempt.id}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-text underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                          >
                            Detail
                            <ArrowUpRight
                              size={12}
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                          </Link>
                        </td>
                      </tr>
                      {attempt.teacherNotes ? (
                        <tr className="bg-surface">
                          <td colSpan={6} className="px-3 pb-3 pt-0">
                            <div className="rounded-[2px] border border-border bg-[#FFFFFF] px-3 py-2 text-[11px] leading-5 text-text-muted">
                              <span className="font-semibold text-text">
                                Catatan guru:{" "}
                              </span>
                              {attempt.teacherNotes}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function TeacherCard({ teacher }: { teacher: TeacherMonitorData }) {
  const [open, setOpen] = React.useState(true);

  return (
    <div className="overflow-hidden rounded-[3px] border border-border bg-[#FFFFFF]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full flex-col gap-3 border-b border-border bg-surface px-4 py-4 text-left transition-colors hover:bg-surface-muted sm:flex-row sm:items-center sm:justify-between lg:px-6"
      >
        <div className="flex min-w-0 items-center gap-3">
          <UserAvatar
            name={teacher.fullName}
            avatarPath={teacher.avatarPath}
            size="md"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-base font-semibold text-text">
                {teacher.fullName}
              </span>
              {teacher.isActive ? (
                <Badge tone="success">Aktif</Badge>
              ) : (
                <Badge tone="muted">Nonaktif</Badge>
              )}
            </div>
            <p className="truncate font-mono text-[11px] text-text-muted">
              @{teacher.username}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 sm:justify-end">
          <div className="flex items-baseline gap-1.5 sm:flex-col sm:items-end sm:gap-0">
            <span className="text-[11px] text-text-muted">Murid</span>
            <span className="font-mono text-sm font-semibold tabular text-text">
              {teacher.studentCount}
            </span>
          </div>

          <div className="flex items-baseline gap-1.5 sm:flex-col sm:items-end sm:gap-0">
            <span className="text-[11px] text-text-muted">Rata-rata</span>
            <span className="font-mono text-sm font-semibold tabular text-text">
              {teacher.overallAverage !== null
                ? `${teacher.overallAverage}%`
                : "-"}
            </span>
          </div>

          <div className="flex items-baseline gap-1.5 sm:flex-col sm:items-end sm:gap-0">
            <span className="text-[11px] text-text-muted">Perlu perhatian</span>
            <span
              className={cn(
                "font-mono text-sm font-semibold tabular",
                teacher.weakStudentCount > 0
                  ? "text-[#A62626]"
                  : "text-text",
              )}
            >
              {teacher.weakStudentCount}
            </span>
          </div>

          <span className="inline-flex text-text-muted">
            {open ? (
              <ChevronDown size={18} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <ChevronRight size={18} strokeWidth={1.5} aria-hidden="true" />
            )}
          </span>
        </div>
      </button>

      {open ? (
        teacher.students.length === 0 ? (
          <div className="px-6 py-8 text-center">
            <p className="text-sm font-medium text-text">
              Belum ada murid yang ditugaskan
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Tugaskan murid ke guru ini melalui halaman Murid.
            </p>
            <Link
              href="/admin/students"
              className="mt-3 inline-flex h-8 items-center rounded-[2px] border border-border bg-[#FFFFFF] px-3 text-xs font-medium text-text transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Kelola murid
            </Link>
          </div>
        ) : (
          <div>
            <div className="hidden grid-cols-[minmax(0,1.6fr)_150px_120px_120px_auto] gap-4 border-b border-border bg-[#FFFFFF] px-6 py-2 text-[11px] font-medium text-text-muted md:grid">
              <span>Murid</span>
              <span>Tren nilai</span>
              <span>Rata-rata</span>
              <span>Nilai terakhir</span>
              <span className="text-right">Riwayat</span>
            </div>
            <div>
              {teacher.students.map((student) => (
                <StudentRowView key={student.id} student={student} />
              ))}
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}

export function TeacherStudentMonitor({
  data,
}: {
  data: TeacherMonitorData[];
}) {
  const [search, setSearch] = React.useState("");
  const [filter, setFilter] = React.useState<TeacherFilter>("all");
  const [sort, setSort] = React.useState<TeacherSort>("name");

  const filteredData = React.useMemo(() => {
    const query = search.trim().toLowerCase();

    const result = data
      .map((teacher) => {
        const teacherMatches =
          query.length === 0 ||
          teacher.fullName.toLowerCase().includes(query) ||
          teacher.username.toLowerCase().includes(query);

        let students = teacher.students;

        if (filter === "attention") {
          students = students.filter(
            (student) =>
              student.averageScore !== null && student.averageScore < 60,
          );
        }

        if (query.length > 0 && !teacherMatches) {
          students = students.filter(
            (student) =>
              student.fullName.toLowerCase().includes(query) ||
              student.username.toLowerCase().includes(query),
          );
        }

        if (!teacherMatches && students.length === 0) return null;
        if (filter === "attention" && students.length === 0) return null;

        const scoredStudents = students.filter(
          (student) => student.averageScore !== null,
        );
        const overallAverage =
          scoredStudents.length > 0
            ? Math.round(
                scoredStudents.reduce(
                  (sum, student) => sum + (student.averageScore ?? 0),
                  0,
                ) / scoredStudents.length,
              )
            : null;
        const weakStudentCount = students.filter(
          (student) =>
            student.averageScore !== null && student.averageScore < 60,
        ).length;

        return {
          ...teacher,
          students,
          studentCount: students.length,
          overallAverage,
          weakStudentCount,
        };
      })
      .filter((teacher): teacher is TeacherMonitorData => teacher !== null);

    result.sort((a, b) => {
      if (sort === "attention" && b.weakStudentCount !== a.weakStudentCount) {
        return b.weakStudentCount - a.weakStudentCount;
      }
      return a.fullName.localeCompare(b.fullName);
    });

    return result;
  }, [data, search, filter, sort]);

  const totalStudents = filteredData.reduce(
    (sum, teacher) => sum + teacher.students.length,
    0,
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-[3px] border border-border bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search
            size={14}
            strokeWidth={1.5}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari guru atau murid"
            aria-label="Cari guru atau murid"
            className="h-9 pl-9 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-40">
            <Select
              value={filter}
              onChange={(event) =>
                setFilter(event.target.value as TeacherFilter)
              }
              aria-label="Filter guru"
              className="h-9 text-xs"
            >
              <option value="all">Semua guru</option>
              <option value="attention">Perlu perhatian</option>
            </Select>
          </div>

          <div className="w-40">
            <Select
              value={sort}
              onChange={(event) => setSort(event.target.value as TeacherSort)}
              aria-label="Urutkan guru"
              className="h-9 text-xs"
            >
              <option value="name">Urut nama</option>
              <option value="attention">Urut perhatian</option>
            </Select>
          </div>
        </div>
      </div>

      <p className="text-xs text-text-muted">
        Menampilkan {filteredData.length} guru dan {totalStudents} murid
        {filter === "attention"
          ? " dengan rata-rata di bawah 60%."
          : "."}
      </p>

      {filteredData.length === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded-[3px] border border-border bg-surface px-6 py-10 text-center">
          <p className="text-sm font-medium text-text">Data tidak ditemukan</p>
          <p className="text-xs text-text-muted">
            Ubah kata kunci atau filter untuk melihat data lain.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filteredData.map((teacher) => (
            <TeacherCard key={teacher.id} teacher={teacher} />
          ))}
        </div>
      )}
    </div>
  );
}

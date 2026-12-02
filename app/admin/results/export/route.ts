import { NextResponse, type NextRequest } from "next/server";
import { getSessionProfile, isStaffRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/format";
import {
  attemptDurationMinutes,
  ATTEMPT_STATUS_LABEL,
  percentage,
} from "@/lib/attempts";
import { parseResultFilters } from "@/lib/results-filter";
import { searchStudentIds } from "@/lib/results-search";
import { wibDayEnd, wibDayStart } from "@/lib/date";

const PAGE_SIZE = 1000;

type AttemptRow = {
  status: string;
  correct_count: number | null;
  total_count: number | null;
  listening_correct: number | null;
  listening_total: number | null;
  reading_correct: number | null;
  reading_total: number | null;
  started_at: string;
  submitted_at: string | null;
  student_id: string;
  profiles: { full_name: string; username: string } | null;
  tests: { title: string; level: number } | null;
};

const HEADER = [
  "Nama murid",
  "Username",
  "Guru",
  "Tes",
  "Level",
  "Mulai (WIB)",
  "Selesai (WIB)",
  "Durasi (menit)",
  "Benar",
  "Total soal",
  "Persentase",
  "Listening benar",
  "Listening total",
  "Reading benar",
  "Reading total",
  "Status",
];

function csvCell(value: string | number | null): string {
  let text = value === null ? "" : String(value);
  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function csvLine(
  row: AttemptRow,
  levelFilter: number | null,
  teacherByStudent: Map<string, string>,
  teacherNames: Map<string, string>,
): string {
  const percent = percentage(row.correct_count, row.total_count);
  const duration = attemptDurationMinutes(row.started_at, row.submitted_at);
  const teacherId = teacherByStudent.get(row.student_id);

  return [
    row.profiles?.full_name ?? "",
    row.profiles?.username ?? "",
    teacherId ? teacherNames.get(teacherId) ?? "" : "",
    row.tests?.title ?? "",
    row.tests?.level ?? (levelFilter ?? ""),
    formatDateTime(row.started_at),
    row.submitted_at ? formatDateTime(row.submitted_at) : "",
    duration ?? "",
    row.correct_count ?? "",
    row.total_count ?? "",
    percent ?? "",
    row.listening_correct ?? "",
    row.listening_total ?? "",
    row.reading_correct ?? "",
    row.reading_total ?? "",
    ATTEMPT_STATUS_LABEL[row.status] ?? row.status,
  ]
    .map(csvCell)
    .join(",");
}

function csvHeaders(): HeadersInit {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="hasil-${stamp}.csv"`,
    "Cache-Control": "no-store",
  };
}

function emptyCsvResponse(): NextResponse {
  return new NextResponse(`\uFEFF${HEADER.map(csvCell).join(",")}\r\n`, {
    status: 200,
    headers: csvHeaders(),
  });
}

export async function GET(request: NextRequest) {
  const session = await getSessionProfile();
  if (!session || !isStaffRole(session.profile.role)) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const filters = parseResultFilters(request.nextUrl.searchParams);
  const supabase = await createClient();

  const [testsResult, teachersResult, assignmentsResult] = await Promise.all([
    supabase
      .from("tests")
      .select("id, level")
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("profiles")
      .select("id, full_name")
      .eq("role", "teacher")
      .limit(500),
    supabase
      .from("teacher_students")
      .select("student_id, teacher_id")
      .is("ended_at", null)
      .limit(10000),
  ]);
  const tests = testsResult.data ?? [];
  const teacherNames = new Map(
    (teachersResult.data ?? []).map((teacher) => [
      teacher.id,
      teacher.full_name,
    ]),
  );
  const teacherByStudent = new Map(
    (assignmentsResult.data ?? []).map((assignment) => [
      assignment.student_id,
      assignment.teacher_id,
    ]),
  );

  let studentIds: string[] | null = null;
  if (filters.q) {
    const studentSearch = await searchStudentIds(supabase, filters.q);
    if (studentSearch.failed) {
      return NextResponse.json({ error: "Gagal membuat CSV." }, { status: 500 });
    }
    if (studentSearch.ids.length === 0) return emptyCsvResponse();
    studentIds = studentSearch.ids;
  }

  let testIdsForLevel: string[] | null = null;
  if (filters.level) {
    testIdsForLevel = tests
      .filter((test) => test.level === filters.level)
      .map((test) => test.id);
    if (testIdsForLevel.length === 0) return emptyCsvResponse();
  }

  // Builder baru dibuat untuk setiap halaman agar filter yang sama dapat
  // dipakai berulang tanpa mengubah state query sebelumnya.
  function buildAttemptsQuery() {
    let query = supabase
      .from("attempts")
      .select(
        "id, student_id, status, correct_count, total_count, listening_correct, listening_total, reading_correct, reading_total, started_at, submitted_at, profiles(full_name, username), tests(title, level)",
      );

    if (filters.studentId) query = query.eq("student_id", filters.studentId);
    if (filters.testId) query = query.eq("test_id", filters.testId);
    if (studentIds) query = query.in("student_id", studentIds);
    if (testIdsForLevel) query = query.in("test_id", testIdsForLevel);
    if (filters.status) query = query.eq("status", filters.status);

    const fromIso = filters.from ? wibDayStart(filters.from) : null;
    const toIso = filters.to ? wibDayEnd(filters.to) : null;
    if (fromIso) query = query.gte("submitted_at", fromIso);
    if (toIso) query = query.lte("submitted_at", toIso);

    return query.order("started_at", { ascending: false }).order("id");
  }

  const firstPage = await buildAttemptsQuery().range(0, PAGE_SIZE - 1);
  if (firstPage.error) {
    return NextResponse.json({ error: "Gagal membuat CSV." }, { status: 500 });
  }

  const firstRows = (firstPage.data ?? []) as AttemptRow[];
  const encoder = new TextEncoder();

  // CSV dialirkan per halaman agar ekspor besar tidak menahan seluruh hasil
  // di memori dan tidak terpotong pada batas maksimum baris PostgREST.
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        controller.enqueue(
          encoder.encode(`\uFEFF${HEADER.map(csvCell).join(",")}\r\n`),
        );

        const enqueueRows = (rows: AttemptRow[]) => {
          if (rows.length === 0) return;
          controller.enqueue(
            encoder.encode(
              `${rows
                .map((row) =>
                  csvLine(
                    row,
                    filters.level,
                    teacherByStudent,
                    teacherNames,
                  ),
                )
                .join("\r\n")}\r\n`,
            ),
          );
        };

        enqueueRows(firstRows);
        if (firstRows.length < PAGE_SIZE) {
          controller.close();
          return;
        }

        let offset = PAGE_SIZE;
        for (;;) {
          const page = await buildAttemptsQuery().range(
            offset,
            offset + PAGE_SIZE - 1,
          );
          if (page.error) {
            controller.error(page.error);
            return;
          }

          const rows = (page.data ?? []) as AttemptRow[];
          enqueueRows(rows);
          if (rows.length < PAGE_SIZE) break;
          offset += PAGE_SIZE;
        }

        controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
  });

  return new NextResponse(stream, { status: 200, headers: csvHeaders() });
}

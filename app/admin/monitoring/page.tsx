import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkButton } from "@/components/ui/link-button";
import { Alert } from "@/components/ui/alert";
import { TeacherStudentMonitor } from "@/components/admin/reports/teacher-student-monitor";
import { OwnerAnalyticsChart } from "@/components/admin/reports/owner-analytics-chart";

export const metadata = {
  title: "Pantau Nilai Murid · Bright Mandarin",
};

export type StudentAttemptSummary = {
  id: string;
  testTitle: string;
  testLevel: number;
  percentage: number;
  correctCount: number;
  totalCount: number;
  listeningCorrect: number | null;
  listeningTotal: number | null;
  readingCorrect: number | null;
  readingTotal: number | null;
  teacherNotes: string | null;
  submittedAt: string | null;
  status: "submitted" | "expired";
};

export type StudentMonitorData = {
  id: string;
  fullName: string;
  username: string;
  avatarPath: string | null;
  isActive: boolean;
  assignedAt: string;
  completedAttemptsCount: number;
  averageScore: number | null;
  latestScore: number | null;
  attempts: StudentAttemptSummary[];
};

export type TeacherMonitorData = {
  id: string;
  fullName: string;
  username: string;
  avatarPath: string | null;
  isActive: boolean;
  studentCount: number;
  overallAverage: number | null;
  weakStudentCount: number;
  students: StudentMonitorData[];
};

export default async function OwnerMonitoringPage() {
  await requireManager();
  const supabase = await createClient();

  const MAX_MONITORING_ATTEMPTS = 10000;

  const [teachersResult, assignmentsResult] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, username, avatar_path, is_active")
      .eq("role", "teacher")
      .order("is_active", { ascending: false })
      .order("full_name", { ascending: true })
      .limit(500),
    supabase
      .from("teacher_students")
      .select("teacher_id, student_id, assigned_at")
      .is("ended_at", null)
      .limit(10000),
  ]);

  const teachers = teachersResult.data ?? [];

  const assignments = assignmentsResult.data ?? [];
  const studentIds = Array.from(new Set(assignments.map((item) => item.student_id)));

  const [studentsResult, attemptsResult] = await Promise.all([
    studentIds.length > 0
      ? supabase
          .from("profiles")
          .select("id, full_name, username, avatar_path, is_active")
          .in("id", studentIds)
          .limit(10000)
      : Promise.resolve({ data: [] }),
    studentIds.length > 0
      ? supabase
          .from("attempts")
          .select(
            "id, student_id, status, correct_count, total_count, listening_correct, listening_total, reading_correct, reading_total, teacher_notes, submitted_at, tests(title, level)",
          )
          .in("student_id", studentIds)
          .in("status", ["submitted", "expired"])
          .order("submitted_at", { ascending: false })
          .limit(MAX_MONITORING_ATTEMPTS)
      : Promise.resolve({ data: [] }),
  ]);

  const attemptsTruncated =
    (attemptsResult.data ?? []).length >= MAX_MONITORING_ATTEMPTS;

  const studentProfileMap = new Map(
    (studentsResult.data ?? []).map((student) => [student.id, student]),
  );

  const studentAttemptsMap = new Map<string, StudentAttemptSummary[]>();
  for (const attempt of attemptsResult.data ?? []) {
    if (!attempt.total_count || attempt.total_count === 0) continue;
    const testData = attempt.tests as { title: string; level: number } | null;
    const list = studentAttemptsMap.get(attempt.student_id) ?? [];
    const percentage = Math.round(
      ((attempt.correct_count ?? 0) / attempt.total_count) * 100,
    );

    list.push({
      id: attempt.id,
      testTitle: testData?.title ?? "Tes",
      testLevel: testData?.level ?? 1,
      percentage,
      correctCount: attempt.correct_count ?? 0,
      totalCount: attempt.total_count,
      listeningCorrect: attempt.listening_correct,
      listeningTotal: attempt.listening_total,
      readingCorrect: attempt.reading_correct,
      readingTotal: attempt.reading_total,
      teacherNotes: attempt.teacher_notes ?? null,
      submittedAt: attempt.submitted_at,
      status: attempt.status as "submitted" | "expired",
    });

    studentAttemptsMap.set(attempt.student_id, list);
  }

  const teacherMonitorList: TeacherMonitorData[] = teachers.map((teacher) => {
    const teacherAssignments = assignments.filter(
      (assignment) => assignment.teacher_id === teacher.id,
    );

    const students: StudentMonitorData[] = teacherAssignments
      .map((assignment) => {
        const profile = studentProfileMap.get(assignment.student_id);
        if (!profile) return null;

        const attempts = studentAttemptsMap.get(assignment.student_id) ?? [];
        const averageScore =
          attempts.length > 0
            ? Math.round(
                attempts.reduce((sum, attempt) => sum + attempt.percentage, 0) /
                  attempts.length,
              )
            : null;
        const latestScore =
          attempts.length > 0 ? attempts[0].percentage : null;

        return {
          id: profile.id,
          fullName: profile.full_name,
          username: profile.username,
          avatarPath: profile.avatar_path,
          isActive: profile.is_active,
          assignedAt: assignment.assigned_at,
          completedAttemptsCount: attempts.length,
          averageScore,
          latestScore,
          attempts,
        };
      })
      .filter((student): student is StudentMonitorData => student !== null)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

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
      id: teacher.id,
      fullName: teacher.full_name,
      username: teacher.username,
      avatarPath: teacher.avatar_path,
      isActive: teacher.is_active,
      studentCount: students.length,
      overallAverage,
      weakStudentCount,
      students,
    };
  });

  const totalStudents = studentIds.length;
  const allScored = teacherMonitorList.flatMap((teacher) =>
    teacher.students
      .map((student) => student.averageScore)
      .filter((value): value is number => value !== null),
  );
  const globalAverage =
    allScored.length > 0
      ? Math.round(
          allScored.reduce((sum, value) => sum + value, 0) / allScored.length,
        )
      : null;
  const totalWeakStudents = teacherMonitorList.reduce(
    (sum, teacher) => sum + teacher.weakStudentCount,
    0,
  );

  return (
    <>
      <PageHeader
        title="Pantau Nilai Murid"
        description="Ringkasan performa belajar murid berdasarkan guru pengampu."
      />

      <div className="flex flex-col gap-8">
        {attemptsTruncated ? (
          <Alert tone="warning">
            Menampilkan {MAX_MONITORING_ATTEMPTS.toLocaleString("id-ID")}{" "}
            pengerjaan terbaru. Ringkasan mungkin belum mencakup riwayat yang
            lebih lama.
          </Alert>
        ) : null}
        <section
          aria-label="Ringkasan nilai"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <StatCard
            label="Guru terdaftar"
            value={teachers.length}
            hint="Guru aktif dan nonaktif"
            tone="primary"
          />
          <StatCard
            label="Murid terpantau"
            value={totalStudents}
            hint="Dari penugasan guru yang aktif"
            tone="success"
          />
          <StatCard
            label="Rata-rata keseluruhan"
            value={globalAverage !== null ? `${globalAverage}%` : "-"}
            hint="Gabungan seluruh tes yang dinilai"
          />
          <StatCard
            label="Murid perlu perhatian"
            value={totalWeakStudents}
            hint="Rata-rata nilai di bawah 60%"
            tone={totalWeakStudents > 0 ? "accent" : "neutral"}
          />
        </section>

        {teacherMonitorList.length === 0 ? (
          <EmptyState
            title="Belum ada data guru"
            description="Tambahkan guru dan tugaskan murid untuk mulai memantau laporan nilai."
            action={
              <LinkButton href="/admin/teachers" size="sm">
                Kelola guru
              </LinkButton>
            }
          />
        ) : (
          <>
            <section
              aria-labelledby="analisis-performa"
              className="flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1">
                <h2
                  id="analisis-performa"
                  className="text-lg font-semibold text-text"
                >
                  Analisis performa
                </h2>
                <p className="text-xs text-text-muted">
                  Bandingkan capaian antar guru atau lihat pergerakan nilai dari
                  waktu ke waktu.
                </p>
              </div>
              <OwnerAnalyticsChart teachers={teacherMonitorList} />
            </section>

            <section
              aria-labelledby="performa-guru"
              className="flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1">
                <h2
                  id="performa-guru"
                  className="text-lg font-semibold text-text"
                >
                  Performa per guru
                </h2>
                <p className="text-xs text-text-muted">
                  Buka kartu guru untuk melihat nilai murid dan riwayat
                  pengerjaan.
                </p>
              </div>
              <TeacherStudentMonitor data={teacherMonitorList} />
            </section>
          </>
        )}
      </div>
    </>
  );
}

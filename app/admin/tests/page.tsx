import { PageHeader } from "@/components/ui/page-header";
import { LinkButton } from "@/components/ui/link-button";
import { EmptyState } from "@/components/ui/empty-state";
import { TestStatusBadge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TestRowActions } from "@/components/admin/tests/test-row-actions";
import { RestoreBackupDialog } from "@/components/admin/tests/restore-backup-dialog";
import { createClient } from "@/lib/supabase/server";
import { isManagerRole, isOwnerRole, requireStaff } from "@/lib/auth";
import { formatDuration } from "@/lib/format";
import Link from "next/link";

export const metadata = { title: "Tes" };

export default async function AdminTestsPage() {
  const profile = await requireStaff();
  const isManager = isManagerRole(profile.role);
  const isOwner = isOwnerRole(profile.role);
  const supabase = await createClient();

  const testsResult = await supabase
    .from("tests")
    .select("id, title, level, duration_minutes, status, created_by, updated_at")
    .order("updated_at", { ascending: false });

  const tests = testsResult.data ?? [];
  const testIds = tests.map((test) => test.id);
  const [statsResult, creatorsResult] = await Promise.all([
    testIds.length > 0
      ? supabase.rpc("get_test_list_stats", { p_test_ids: testIds })
      : Promise.resolve({ data: [] }),
    isManager
      ? supabase
          .from("profiles")
          .select("id, full_name")
          .in("role", ["owner", "admin", "teacher"])
      : Promise.resolve({ data: [] }),
  ]);

  const questionCounts = new Map(
    (statsResult.data ?? []).map((row) => [row.test_id, row.question_count]),
  );
  const attemptCounts = new Map(
    (statsResult.data ?? []).map((row) => [row.test_id, row.attempt_count]),
  );

  let creatorNames = new Map<string, string>([
    [profile.id, profile.full_name],
  ]);
  if (isManager) {
    creatorNames = new Map(
      (creatorsResult.data ?? []).map((creator) => [
        creator.id,
        creator.full_name,
      ]),
    );
  }

  return (
    <>
      <PageHeader
        title="Tes"
        description={
          isOwner
            ? "Buat, tugaskan, dan kelola seluruh tes HSK."
            : isManager
              ? "Seluruh tes HSK. Pengelolaan tes hanya oleh owner."
              : "Tes yang ditugaskan kepada Anda."
        }
        actions={
          isOwner ? (
            <>
              <LinkButton href="/admin/backup" variant="secondary">
                Backup bank soal
              </LinkButton>
              <RestoreBackupDialog />
              <LinkButton href="/admin/tests/new">Buat tes</LinkButton>
            </>
          ) : undefined
        }
      />

      {testsResult.error ? (
        <EmptyState
          title="Gagal memuat tes"
          description="Periksa koneksi, lalu muat ulang halaman."
        />
      ) : tests.length === 0 ? (
        <EmptyState
          title="Belum ada tes"
          description={
            isOwner
              ? "Buat tes pertama untuk mulai menambahkan soal."
              : isManager
                ? "Belum ada tes. Tes baru hanya dapat dibuat oleh owner."
                : "Tunggu owner menugaskan tes kepada Anda."
          }
          action={
            isOwner ? (
              <LinkButton href="/admin/tests/new">Buat tes</LinkButton>
            ) : undefined
          }
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">No</TableHead>
              <TableHead className="w-[26%] min-w-[160px] text-left">
                Judul
              </TableHead>
              {isManager ? (
                <TableHead className="w-[14%] text-left">Pemilik</TableHead>
              ) : null}
              <TableHead numeric className="w-[8%]">
                Level
              </TableHead>
              <TableHead numeric className="w-[10%]">
                Durasi
              </TableHead>
              <TableHead numeric className="w-[7%]">
                Soal
              </TableHead>
              <TableHead numeric className="w-[10%]">
                Pengerjaan
              </TableHead>
              <TableHead className="w-[12%]">Status</TableHead>
              <TableHead className="w-16">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tests.map((test, index) => (
              <TableRow key={test.id}>
                <TableCell className="font-mono text-xs tabular">
                  {index + 1}
                </TableCell>
                <TableCell className="text-left font-medium">
                  <Link
                    href={`/admin/tests/${test.id}`}
                    className="hover:text-primary hover:underline"
                  >
                    {test.title}
                  </Link>
                </TableCell>
                {isManager ? (
                  <TableCell className="text-left text-text-muted">
                    {test.created_by
                      ? creatorNames.get(test.created_by) ?? "-"
                      : "-"}
                  </TableCell>
                ) : null}
                <TableCell numeric>HSK {test.level}</TableCell>
                <TableCell numeric>
                  {formatDuration(test.duration_minutes)}
                </TableCell>
                <TableCell numeric>{questionCounts.get(test.id) ?? 0}</TableCell>
                <TableCell numeric>{attemptCounts.get(test.id) ?? 0}</TableCell>
                <TableCell>
                  <TestStatusBadge status={test.status} />
                </TableCell>
                <TableCell>
                  <TestRowActions
                    test={{
                      id: test.id,
                      title: test.title,
                      hasAttempts: (attemptCounts.get(test.id) ?? 0) > 0,
                    }}
                    canManage={isOwner}
                    canDuplicate={isOwner}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

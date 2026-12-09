import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { CreateAdminDialog } from "@/components/admin/admins/create-admin-dialog";
import { AdminRowActions } from "@/components/admin/admins/admin-row-actions";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UserAvatar } from "@/components/ui/user-avatar";
import { createClient } from "@/lib/supabase/server";
import { requireOwner } from "@/lib/auth";
import { formatDate } from "@/lib/format";

export const metadata = { title: "Admin" };

export default async function AdminsPage() {
  await requireOwner();
  const supabase = await createClient();

  const admins = await supabase
    .from("profiles")
    .select("id, full_name, username, is_active, email, avatar_path, created_at")
    .eq("role", "admin")
    .order("created_at", { ascending: true });

  const rows = admins.data ?? [];

  return (
    <>
      <PageHeader
        title="Admin"
        description="Kelola akun admin. Hanya owner yang dapat menambah atau mengubah akun admin."
        actions={<CreateAdminDialog />}
      />

      {admins.error ? (
        <Alert tone="error">
          Data admin belum dapat dimuat. Periksa koneksi, lalu muat ulang halaman.
        </Alert>
      ) : rows.length === 0 ? (
        <EmptyState
          title="Belum ada admin"
          description="Tambahkan akun admin pertama agar tes, murid, guru, dan hasil dapat dikelola bersama."
          action={<CreateAdminDialog />}
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">No</TableHead>
              <TableHead className="w-[24%] min-w-[180px]">Admin</TableHead>
              <TableHead className="w-[16%]">Username</TableHead>
              <TableHead className="w-[24%]">Email notifikasi</TableHead>
              <TableHead className="w-[14%]">Bergabung</TableHead>
              <TableHead className="w-[12%]">Status</TableHead>
              <TableHead className="w-16">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((admin, index) => (
              <TableRow key={admin.id}>
                <TableCell className="font-mono text-xs tabular">
                  {index + 1}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    <UserAvatar
                      name={admin.full_name}
                      avatarPath={admin.avatar_path}
                      size="sm"
                    />
                    <span className="font-medium">{admin.full_name}</span>
                  </div>
                </TableCell>
                <TableCell className="font-mono text-xs tabular text-text-muted">
                  @{admin.username}
                </TableCell>
                <TableCell>
                  {admin.email ? (
                    <span className="font-mono text-xs">{admin.email}</span>
                  ) : (
                    <span className="text-xs text-text-muted">Belum diisi</span>
                  )}
                </TableCell>
                <TableCell className="font-mono text-xs tabular text-text-muted">
                  {formatDate(admin.created_at)}
                </TableCell>
                <TableCell>
                  {admin.is_active ? (
                    <Badge tone="success">Aktif</Badge>
                  ) : (
                    <Badge tone="muted">Nonaktif</Badge>
                  )}
                </TableCell>
                <TableCell>
                  <AdminRowActions
                    admin={{
                      id: admin.id,
                      fullName: admin.full_name,
                      username: admin.username,
                      email: admin.email,
                      isActive: admin.is_active,
                    }}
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

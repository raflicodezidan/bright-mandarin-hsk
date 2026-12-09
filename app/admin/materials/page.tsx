import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { UploadMaterialDialog } from "@/components/admin/materials/upload-material-dialog";
import { DeleteMaterialButton } from "@/components/admin/materials/delete-material-button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { isOwnerRole, requireStaff } from "@/lib/auth";
import { formatBytes, formatDate } from "@/lib/format";

export const metadata = { title: "Materi" };

export default async function MaterialsPage() {
  const profile = await requireStaff();
  const isOwner = isOwnerRole(profile.role);
  const supabase = await createClient();

  const materials = await supabase
    .from("materials")
    .select(
      "id, title, description, level, file_name, file_size, created_at",
    )
    .order("created_at", { ascending: false });

  const rows = materials.data ?? [];

  return (
    <>
      <PageHeader
        title="Materi"
        description={
          isOwner
            ? "Unggah dan kelola materi PDF privat untuk guru."
            : "Materi PDF yang dibagikan owner untuk Anda."
        }
        actions={isOwner ? <UploadMaterialDialog /> : undefined}
      />

      {materials.error ? (
        <EmptyState
          title="Gagal memuat materi"
          description="Periksa koneksi, lalu muat ulang halaman."
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title="Belum ada materi"
          description={
            isOwner
              ? "Unggah materi PDF pertama agar guru dapat membukanya di aplikasi."
              : "Tunggu owner mengunggah materi PDF."
          }
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">No</TableHead>
              <TableHead className="w-[40%] min-w-[220px]">Judul</TableHead>
              <TableHead className="w-[10%]">Level</TableHead>
              <TableHead className="w-[16%]">File</TableHead>
              <TableHead className="w-[14%]">Diunggah</TableHead>
              <TableHead className="w-24">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((material, index) => (
              <TableRow key={material.id}>
                <TableCell className="font-mono text-xs tabular">
                  {index + 1}
                </TableCell>
                <TableCell>
                  <Link
                    href={`/admin/materials/${material.id}`}
                    className="text-sm font-medium text-text hover:text-primary hover:underline"
                  >
                    {material.title}
                  </Link>
                  {material.description ? (
                    <p className="mt-1 line-clamp-1 text-xs text-text-muted">
                      {material.description}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell>
                  {material.level ? (
                    <Badge tone="primary">HSK {material.level}</Badge>
                  ) : (
                    <span className="text-xs text-text-muted">Semua level</span>
                  )}
                </TableCell>
                <TableCell>
                  <p className="max-w-[180px] truncate font-mono text-xs text-text-muted">
                    {material.file_name}
                  </p>
                  <p className="text-xs text-text-muted">
                    {formatBytes(material.file_size)}
                  </p>
                </TableCell>
                <TableCell className="font-mono text-xs tabular text-text-muted">
                  {formatDate(material.created_at)}
                </TableCell>
                <TableCell>
                  {isOwner ? (
                    <DeleteMaterialButton
                      materialId={material.id}
                      title={material.title}
                    />
                  ) : (
                    <span className="text-xs text-text-muted">-</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

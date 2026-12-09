import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { LinkButton } from "@/components/ui/link-button";
import { Badge } from "@/components/ui/badge";
import { MaterialViewer } from "@/components/admin/materials/material-viewer";
import { DeleteMaterialButton } from "@/components/admin/materials/delete-material-button";
import { createClient } from "@/lib/supabase/server";
import { isOwnerRole, requireStaff } from "@/lib/auth";
import { formatBytes, formatDateTime } from "@/lib/format";

export const metadata = { title: "Materi" };

export default async function MaterialDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const profile = await requireStaff();
  const isOwner = isOwnerRole(profile.role);
  const { id } = await params;
  const supabase = await createClient();

  const material = await supabase
    .from("materials")
    .select(
      "id, title, description, level, file_name, file_size, storage_path, created_at",
    )
    .eq("id", id)
    .maybeSingle();

  if (!material.data) notFound();

  const item = material.data;

  return (
    <>
      <PageHeader
        title={item.title}
        description={item.description || "Materi PDF privat."}
        actions={
          <>
            {isOwner ? (
              <DeleteMaterialButton
                materialId={item.id}
                title={item.title}
              />
            ) : null}
            <LinkButton href="/admin/materials" variant="secondary">
              <ArrowLeft size={15} strokeWidth={1.5} aria-hidden="true" />
              Kembali
            </LinkButton>
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3 border-b border-border pb-4">
          {item.level ? (
            <Badge tone="primary">HSK {item.level}</Badge>
          ) : (
            <Badge tone="neutral">Semua level</Badge>
          )}
          <span className="font-mono text-xs text-text-muted">
            {item.file_name} · {formatBytes(item.file_size)}
          </span>
          <span className="text-xs text-text-muted">
            Diunggah {formatDateTime(item.created_at)}
          </span>
          <span className="text-xs text-text-muted">
            Materi ini hanya dapat dibuka di dalam aplikasi.
          </span>
        </div>

        <MaterialViewer src={`/api/materials/${item.id}`} />

        <p className="text-xs text-text-muted">
          Butuh bantuan?{" "}
          <Link href="/admin/materials" className="underline-offset-2 hover:underline">
            Kembali ke daftar materi
          </Link>
          .
        </p>
      </div>
    </>
  );
}

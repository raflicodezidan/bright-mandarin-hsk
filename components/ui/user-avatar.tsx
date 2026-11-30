"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Camera, Trash2, Loader2 } from "lucide-react";
import { compressAvatarImage } from "@/lib/image-compress";
import { uploadAvatarAction, removeAvatarAction } from "@/app/(auth)/avatar/actions";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

export type AvatarSize = "sm" | "md" | "lg" | "xl" | "2xl";

export function UserAvatar({
  name,
  avatarPath,
  size = "md",
  className,
}: {
  name: string;
  avatarPath?: string | null;
  size?: AvatarSize;
  className?: string;
}) {
  const [failedPath, setFailedPath] = React.useState<string | null>(null);

  const imageError = avatarPath != null && failedPath === avatarPath;

  const sizeClasses: Record<AvatarSize, string> = {
    sm: "size-7 text-[10px]",
    md: "size-9 text-xs",
    lg: "size-12 text-sm",
    xl: "size-16 text-base font-semibold",
    "2xl": "size-24 text-xl font-semibold",
  };

  const pxSizes: Record<AvatarSize, number> = {
    sm: 28,
    md: 36,
    lg: 48,
    xl: 64,
    "2xl": 96,
  };

  const initials = React.useMemo(() => {
    if (!name) return "BM";
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "BM";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [name]);

  if (avatarPath && !imageError) {
    const src = `/api/media?path=${encodeURIComponent(avatarPath)}`;
    return (
      <div
        className={cn(
          "relative overflow-hidden rounded-[4px] border border-border bg-surface-muted shrink-0 select-none",
          sizeClasses[size],
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center font-mono font-medium text-text"
        >
          {initials}
        </span>
        <Image
          key={avatarPath}
          src={src}
          alt={`Foto profil ${name}`}
          width={pxSizes[size]}
          height={pxSizes[size]}
          className="absolute inset-0 h-full w-full object-cover"
          onError={() => setFailedPath(avatarPath)}
          unoptimized
        />
      </div>
    );
  }

  return (
    <div
      aria-label={`Inisial ${name}`}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-[4px] border border-border bg-surface-muted font-mono font-medium text-text select-none",
        sizeClasses[size],
        className,
      )}
    >
      {initials}
    </div>
  );
}

// Komponen interaktif untuk mengubah foto profil (dengan kompresi otomatis)
export function AvatarUploadButton({
  name,
  currentAvatarPath,
  onUpdated,
  avatarSize = "lg",
  showAvatar = true,
}: {
  name: string;
  currentAvatarPath?: string | null;
  onUpdated?: (newPath: string | null) => void;
  avatarSize?: AvatarSize;
  showAvatar?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [uploadedPath, setUploadedPath] = React.useState<string | null>(null);
  const avatarPath = uploadedPath ?? currentAvatarPath ?? null;
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setLoading(true);

    try {
      // Kompresi di browser: WebP 256x256, quality 0.82 (~15-35 KB).
      const { blob, mime, ext } = await compressAvatarImage(file, 256, 0.82);

      const compressedFile = new File([blob], `avatar.${ext}`, { type: mime });

      const formData = new FormData();
      formData.append("file", compressedFile);

      const res = await uploadAvatarAction(formData);
      if (res.ok) {
        setUploadedPath(res.avatarPath);
        onUpdated?.(res.avatarPath);
        toast("Foto profil berhasil diperbarui.");
        router.refresh();
      } else {
        setError(res.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengompres gambar.");
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleRemove() {
    setError(null);
    setLoading(true);

    try {
      const res = await removeAvatarAction();
      if (res.ok) {
        setUploadedPath(null);
        onUpdated?.(null);
        toast("Foto profil berhasil dihapus.");
        router.refresh();
      } else {
        setError(res.error);
      }
    } catch {
      setError("Gagal menghapus foto profil.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {showAvatar ? (
          <div className="relative">
            <UserAvatar name={name} avatarPath={avatarPath} size={avatarSize} />
            {loading ? (
              <div className="absolute inset-0 flex items-center justify-center rounded-[4px] bg-black/40 text-white">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-border bg-[#FFFFFF] px-3 text-xs font-medium text-text transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {loading ? (
              <Loader2 size={13} className="animate-spin" aria-hidden="true" />
            ) : (
              <Camera size={13} strokeWidth={1.5} aria-hidden="true" />
            )}
            <span>{avatarPath ? "Ganti foto" : "Unggah foto"}</span>
          </button>

          {avatarPath ? (
            <button
              type="button"
              disabled={loading}
              onClick={handleRemove}
              aria-label="Hapus foto profil"
              className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-border bg-[#FFFFFF] px-3 text-xs font-medium text-accent transition-colors hover:bg-accent-subtle disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Hapus</span>
            </button>
          ) : null}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleFileChange}
        />
      </div>

      <p className="text-[11px] leading-4 text-text-muted">
        Format JPG, PNG, atau WebP. Gambar otomatis dikompresi ke WebP 256 px
        agar hemat penyimpanan dan cepat dimuat.
      </p>

      {error ? (
        <p className="text-[11px] font-medium text-accent" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

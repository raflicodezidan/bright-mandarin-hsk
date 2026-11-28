"use client";

import * as React from "react";
import Image from "next/image";
import { Camera, Trash2, Loader2 } from "lucide-react";
import { compressAvatarImage } from "@/lib/image-compress";
import { uploadAvatarAction, removeAvatarAction } from "@/app/(auth)/avatar/actions";
import { cn } from "@/lib/utils";

export function UserAvatar({
  name,
  avatarPath,
  size = "md",
  className,
}: {
  name: string;
  avatarPath?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const [imageError, setImageError] = React.useState(false);

  const sizeClasses = {
    sm: "size-7 text-[10px]",
    md: "size-9 text-xs",
    lg: "size-12 text-sm",
    xl: "size-16 text-base font-semibold",
  };

  const pxSizes = {
    sm: 28,
    md: 36,
    lg: 48,
    xl: 64,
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
          "relative overflow-hidden rounded-[4px] border border-[#DCD9D0] bg-[#ECEAE3] shrink-0 select-none",
          sizeClasses[size],
          className,
        )}
      >
        <Image
          src={src}
          alt={`Foto profil ${name}`}
          width={pxSizes[size]}
          height={pxSizes[size]}
          className="h-full w-full object-cover"
          onError={() => setImageError(true)}
          unoptimized
        />
      </div>
    );
  }

  return (
    <div
      aria-label={`Inisial ${name}`}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-[4px] border border-[#DCD9D0] bg-[#ECEAE3] font-mono font-medium text-[#18181B] select-none",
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
}: {
  name: string;
  currentAvatarPath?: string | null;
  onUpdated?: (newPath: string | null) => void;
}) {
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
      // 1. Kompresi gambar di browser (WebP 256x256 max, quality 0.82)
      // File asli 2-5 MB dikompres menjadi ~20-40 KB
      const { blob, mime, ext } = await compressAvatarImage(file, 256, 0.82);

      const compressedFile = new File([blob], `avatar.${ext}`, { type: mime });

      const formData = new FormData();
      formData.append("file", compressedFile);

      // 2. Upload ke server & update database
      const res = await uploadAvatarAction(formData);
      if (res.ok) {
        setUploadedPath(res.avatarPath);
        onUpdated?.(res.avatarPath);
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
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <div className="relative group">
          <UserAvatar name={name} avatarPath={avatarPath} size="lg" />
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center rounded-[4px] bg-[#18181B]/40 text-[#FFFFFF]">
              <Loader2 size={16} className="animate-spin" />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded-[2px] border border-[#DCD9D0] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F4F3EF] transition-colors disabled:opacity-60"
            >
              <Camera size={13} strokeWidth={1.5} />
              <span>{avatarPath ? "Ganti Foto" : "Unggah Foto"}</span>
            </button>

            {avatarPath && (
              <button
                type="button"
                disabled={loading}
                onClick={handleRemove}
                title="Hapus foto profil"
                className="flex items-center rounded-[2px] border border-[#DCD9D0] bg-[#FFFFFF] p-1 text-xs text-[#A62626] hover:bg-[#F4F3EF] transition-colors disabled:opacity-60"
              >
                <Trash2 size={13} strokeWidth={1.5} />
              </button>
            )}
          </div>
          <span className="font-mono text-[10px] text-[#71717A]">
            Otomatis dikompresi (WebP 256px, hemat data)
          </span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleFileChange}
        />
      </div>

      {error && (
        <span className="text-[11px] font-medium text-[#A62626]">{error}</span>
      )}
    </div>
  );
}

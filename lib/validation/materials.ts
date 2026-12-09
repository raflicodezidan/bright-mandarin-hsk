import { z } from "zod";

export const materialUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  contentType: z.literal("application/pdf"),
  size: z
    .number()
    .int()
    .positive()
    .max(20 * 1024 * 1024, "Ukuran PDF maksimal 20 MB."),
});

export const materialDraftSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Judul materi wajib diisi.")
    .max(200, "Judul materi maksimal 200 karakter."),
  description: z
    .string()
    .trim()
    .max(1000, "Deskripsi maksimal 1000 karakter.")
    .default(""),
  level: z.coerce.number().int().min(1).max(9).nullable().default(null),
  storagePath: z.string().regex(/^materials\/[0-9a-f-]{36}\.pdf$/i),
  fileName: z.string().trim().min(1).max(200),
  fileSize: z.number().int().nonnegative().max(20 * 1024 * 1024),
});

export const materialUpdateSchema = z.object({
  materialId: z.string().uuid(),
  title: z
    .string()
    .trim()
    .min(1, "Judul materi wajib diisi.")
    .max(200, "Judul materi maksimal 200 karakter."),
  description: z
    .string()
    .trim()
    .max(1000, "Deskripsi maksimal 1000 karakter."),
  level: z.coerce.number().int().min(1).max(9).nullable(),
});

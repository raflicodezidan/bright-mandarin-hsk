import { z } from "zod";

export const profileEmailSchema = z.object({
  email: z
    .string()
    .trim()
    .max(254, "Email maksimal 254 karakter.")
    .refine(
      (value) => value === "" || z.string().email().safeParse(value).success,
      "Format email tidak valid.",
    ),
});

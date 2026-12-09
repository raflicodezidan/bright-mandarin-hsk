import { z } from "zod";
import {
  fullNameSchema,
  passwordSchema,
  usernameSchema,
} from "@/lib/validation/students";

export const createAdminAccountSchema = z.object({
  fullName: fullNameSchema,
  username: usernameSchema,
  password: passwordSchema,
});

export const adminIdSchema = z.object({
  adminId: z.string().uuid(),
});

export const toggleAdminSchema = z.object({
  adminId: z.string().uuid(),
  isActive: z.boolean(),
});

export const resetAdminPasswordSchema = z.object({
  adminId: z.string().uuid(),
  password: passwordSchema,
});

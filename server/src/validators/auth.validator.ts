import { z } from "zod";

export const loginSchema = z
  .object({
    email: z.string().trim().min(1, "Email or faculty ID is required").optional(),
    loginId: z.string().trim().min(1, "Email or faculty ID is required").optional(),
    password: z.string().min(1, "Password is required"),
    role: z.enum(["faculty", "admin"]).optional(),
  })
  .refine((data) => Boolean(data.email || data.loginId), {
    message: "Email or faculty ID is required",
    path: ["loginId"],
  });

export const studentDobSchema = z.object({
  registrationNumber: z
    .string()
    .trim()
    .min(1, "Registration number is required")
    .max(32, "Invalid registration number"),
  dateOfBirth: z.string().trim().min(1, "Date of birth is required"),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, "Token is required"),
  newPassword: z.string().min(6, "Password must be at least 6 characters"),
});

export const requestResetSchema = z.object({
  email: z.string().email("Invalid email"),
});

export const verifyEmailSchema = z.object({
  token: z.string().min(1, "Token is required"),
});

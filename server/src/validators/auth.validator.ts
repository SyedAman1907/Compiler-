import { z } from "zod";

export const registerSchema = z.object({
  registrationNumber: z.string().min(1, "Registration number is required"),
  academicYear: z.string().min(1, "Academic year is required"),
  year: z.preprocess(
    (val) => (typeof val === "string" ? parseInt(val, 10) : val),
    z.number().int().min(1).max(4, "Year must be between 1 and 4")
  ),
  semester: z.preprocess(
    (val) => (typeof val === "string" ? parseInt(val, 10) : val),
    z.number().int().positive("Semester must be a positive number")
  ),
  email: z.string().email("Invalid college email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  confirmPassword: z.string().optional(),
  role: z.string().optional(),
}).refine((data) => {
  // Client-side (wizard) already confirms password match; server enforces
  // when confirmPassword is supplied.
  if (!data.confirmPassword) return true;
  return data.password === data.confirmPassword;
}, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
});

export const loginSchema = z.object({
  email: z.string().email("Invalid email address").optional(),
  registrationNumber: z.string().optional(),
  password: z.string().min(1, "Password is required"),
  role: z.enum(["student", "faculty", "admin"]).optional(),
}).refine((data) => data.email || data.registrationNumber, {
  message: "Email or registration number is required",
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

export const studentDobSchema = z.object({
  registrationNumber: z.string().min(1, "Registration number is required"),
  dateOfBirth: z.string().min(1, "Date of birth is required"),
});

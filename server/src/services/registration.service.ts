import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { signAccessToken, TokenPayload } from "./jwt.service";
import { ApiError } from "../middleware/error";

export interface ValidateRegistrationInput {
  registrationNumber: string;
  academicYear: string;
  year: number;
  semester: number;
}

export interface ValidateRegistrationOutput {
  valid: boolean;
  registrationNumber: string;
  year: number;
  semester: number;
  academicYear: string;
  hasAccount: boolean;
  error?: string;
}

export interface LabItem {
  subjectCode: string;
  subjectName: string;
  facultyId: string;
  facultyName: string;
}

export interface LabsOutput {
  year: number;
  semester: number;
  labs: LabItem[];
}

export interface GetLabsInput {
  year: number;
  semester: number;
  registrationNumber?: string;
}

export interface RegisterInput {
  registrationNumber: string;
  academicYear: string;
  year: number;
  semester: number;
  email: string;
  password: string;
  role?: string;
}

/**
 * Step 1: Validate academic details against the official StudentMaster record.
 * Returns only non-private fields (no email/fullName exposure beyond what's needed
 * for the wizard). Rate-limited by the caller route.
 */
export async function validateRegistration(
  input: ValidateRegistrationInput
): Promise<ValidateRegistrationOutput> {
  const registrationNumber = input.registrationNumber.trim().toUpperCase();

  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber },
    select: {
      id: true,
      registrationNumber: true,
      fullName: true,
      email: true,
      academicYear: true,
      year: true,
      semester: true,
      section: true,
      group: true,
      isActive: true,
      allocations: {
        where: { isActive: true },
        select: { id: true, subjectCode: true, subjectName: true, facultyId: true },
      },
    },
  });

  if (!studentMaster) {
    throw new ApiError(
      "Registration number not found in official student records. Please contact the administrator.",
      404
    );
  }

  if (!studentMaster.isActive) {
    throw new ApiError(
      "Your student record is inactive. Please contact the administrator.",
      403
    );
  }

  // Check whether an account already exists for this registration number
  const existingByReg = await prisma.user.findUnique({
    where: { registrationNumber },
    select: { id: true, email: true, status: true, emailVerified: true },
  });
  const hasAccount = Boolean(existingByReg);
  if (hasAccount) {
    throw new ApiError(
      "An account already exists with this registration number. Please sign in instead.",
      409
    );
  }

  // Validate academic year and semester against the official record
  const yearMatch = studentMaster.year === input.year;
  const semesterMatch = studentMaster.semester === input.semester;
  const academicYearMatch = studentMaster.academicYear === input.academicYear;

  if (!yearMatch || !semesterMatch || !academicYearMatch) {
    throw new ApiError(
      "Selected year, semester, or academic session does not match your official academic records.",
      422
    );
  }

  return {
    valid: true,
    registrationNumber: studentMaster.registrationNumber,
    year: studentMaster.year,
    semester: studentMaster.semester,
    academicYear: studentMaster.academicYear,
    hasAccount: false,
  };
}

/**
 * Step 3: Retrieve laboratory assignments for a year/semester from the backend
 * academic configuration. Never hardcoded in the frontend.
 */
export async function getLabs(input: GetLabsInput): Promise<LabsOutput> {
  const where: Record<string, unknown> = { year: input.year, semester: input.semester, isActive: true };

  let studentId: string | undefined;
  if (input.registrationNumber) {
    const studentMaster = await prisma.studentMaster.findUnique({
      where: { registrationNumber: input.registrationNumber.trim().toUpperCase() },
      select: { id: true },
    });
    if (!studentMaster) {
      throw new ApiError("Student record not found", 404);
    }
    studentId = studentMaster.id;
    where["studentId"] = studentId;
  }

  const allocations = await prisma.labAllocation.findMany({
    where,
    include: {
      faculty: {
        select: { employeeId: true, fullName: true },
      },
    },
    orderBy: [{ subjectCode: "asc" }, { faculty: { fullName: "asc" } }],
  });

  // Deduplicate by subjectCode so each laboratory appears once per student
  const seen = new Set<string>();
  const labs: LabItem[] = [];
  for (const a of allocations) {
    if (seen.has(a.subjectCode)) continue;
    seen.add(a.subjectCode);
    labs.push({
      subjectCode: a.subjectCode,
      subjectName: a.subjectName,
      facultyId: a.facultyId,
      facultyName: a.faculty.fullName || a.faculty.employeeId,
    });
  }

  return { year: input.year, semester: input.semester, labs };
}

/**
 * Final registration: create an authentication account linked to the existing
 * StudentMaster record within a transaction. Roll back on any failure.
 */
export async function registerUser(input: RegisterInput) {
  const registrationNumber = input.registrationNumber.trim().toUpperCase();
  const email = input.email.trim().toLowerCase();

  // Step 1: Look up the official student record with allocations
  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber },
    include: {
      allocations: {
        where: { isActive: true },
        include: { faculty: { select: { id: true, fullName: true, email: true } } },
      },
    },
  });

  if (!studentMaster) {
    throw new ApiError(
      "Registration number not found in official student records.",
      404
    );
  }

  // Step 2: Validate academic details
  if (
    studentMaster.academicYear !== input.academicYear ||
    studentMaster.year !== input.year ||
    studentMaster.semester !== input.semester
  ) {
    throw new ApiError(
      "Selected year, semester, or academic session does not match your official academic records.",
      422
    );
  }

  // Step 3: Prevent duplicate accounts
  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { registrationNumber }] },
  });
  if (existing) {
    throw new ApiError("Email or registration number already registered", 409);
  }

  // Step 4: Validate laboratory allocations exist
  if (!studentMaster.allocations || studentMaster.allocations.length === 0) {
    throw new ApiError(
      "Laboratory allocation is incomplete. Please contact the administrator.",
      422
    );
  }

  // Step 5: Transactional account creation
  const result = await prisma.$transaction(async (tx) => {
    const passwordHash = await argon2.hash(input.password);

    const user = await tx.user.create({
      data: {
        email,
        passwordHash,
        fullName: studentMaster.fullName,
        registrationNumber: studentMaster.registrationNumber,
        department: studentMaster.department || null,
        year: studentMaster.year,
        semester: studentMaster.semester,
        section: studentMaster.section || null,
        collegeName: null,
        role: "STUDENT",
        status: "PENDING_VERIFICATION",
        emailVerified: false,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        status: true,
        registrationNumber: true,
        emailVerified: true,
        createdAt: true,
      },
    });

    // Link student profile
    await tx.studentProfile.create({
      data: { userId: user.id },
    });

    return user;
  });

  // Generate email verification token (kept in memory by the frontend only;
  // never written to localStorage, logs, or URLs by the client)
  const verificationToken = jwt.sign(
    { userId: result.id, type: "email_verification" },
    env.JWT_ACCESS_SECRET,
    { expiresIn: "24h" }
  );

  return {
    user: result,
    verificationToken,
    verificationPending: true,
  };
}

import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { invalidateCachePrefix } from "../lib/cache";
import {
  getLeetCodeScoringConfig,
  validateAndFetchPublicLeetCodeProfile,
} from "./leetcodeSync.service";

export interface StudentProfileData {
  id: string;
  registrationNumber: string;
  fullName: string;
  email: string | null;
  mobileNumber: string | null;
  dobConfigured: boolean;
  profileCompleted: boolean;
  profileCompletedAt: Date | null;
  emailVerifiedAt: Date | null;
  mobileVerifiedAt: Date | null;
  department: string | null;
  year: number | null;
  semester: number | null;
  section: string | null;
  group: string | null;
  academicYear: string | null;
  batch: string | null;
  leetcode: {
    username: string;
    profileUrl: string;
    easySolved: number;
    mediumSolved: number;
    hardSolved: number;
    totalSolved: number;
    contestRating: number | null;
    verificationStatus: string;
    verified: boolean;
    lastSyncStatus: string | null;
    lastSyncedAt: Date | null;
  } | null;
  laboratories: Array<{ subjectCode: string; subjectName: string; facultyName: string }>;
}

const PLACEHOLDER_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "invalid",
  "placeholder.com",
  "college.edu",
  "temp.com",
]);

export function isPlaceholderOrGeneratedEmail(email: string, registrationNumber?: string | null): boolean {
  const clean = String(email || "").trim().toLowerCase();
  if (!clean || !clean.includes("@")) return true;
  const [local, domain] = clean.split("@");
  if (!local || !domain) return true;
  if (PLACEHOLDER_EMAIL_DOMAINS.has(domain)) return true;
  if (/^(test|demo|fake|placeholder|noreply|temp)/.test(local)) return true;
  // Reject system-generated <regno>@rgmcet.edu.in placeholder addresses
  const reg = String(registrationNumber || "").trim().toLowerCase();
  if (reg && clean === `${reg}@rgmcet.edu.in`) return true;
  return false;
}

export function validateStudentEmail(rawEmail: string, registrationNumber?: string | null): string {
  const email = String(rawEmail || "").trim().toLowerCase();
  if (!email) {
    throw new ApiError("A valid personal or institutional email address is required.", 400);
  }
  const emailRegex = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
  if (!emailRegex.test(email) || email.length > 254) {
    throw new ApiError("Invalid email address format.", 400);
  }
  if (isPlaceholderOrGeneratedEmail(email, registrationNumber)) {
    throw new ApiError(
      "System-generated or placeholder email addresses cannot be used. Please enter your actual active email address.",
      400
    );
  }
  return email;
}

export function validateIndianMobile(rawMobile: string): string {
  const raw = String(rawMobile || "").trim();
  if (!raw) throw new ApiError("Mobile number is required.", 400);
  if (/[A-Za-z]/.test(raw)) {
    throw new ApiError("Mobile number must contain digits only (no letters).", 400);
  }
  let digits = raw.replace(/[\s()-]/g, "");
  if (digits.startsWith("+91")) digits = digits.slice(3);
  else if (digits.startsWith("91") && digits.length === 12) digits = digits.slice(2);
  else if (digits.startsWith("0") && digits.length === 11) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) {
    throw new ApiError("Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.", 400);
  }
  return `+91${digits}`;
}

function sanitizeCompletedAt(dt: Date | null | undefined): Date | null {
  if (!dt) return null;
  const ms = new Date(dt).getTime();
  // Guard against epoch (1/1/1970) or invalid dates
  if (!Number.isFinite(ms) || ms < new Date("2020-01-01T00:00:00Z").getTime()) return null;
  return new Date(ms);
}

export async function validateLeetCodeForOnboarding(userId: string, leetcodeInput: string) {
  return validateAndFetchPublicLeetCodeProfile(leetcodeInput, userId);
}

export async function getStudentProfile(userId: string): Promise<StudentProfileData> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      status: true,
      registrationNumber: true,
      department: true,
      year: true,
      semester: true,
      section: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  if (!user) throw new ApiError("Student not found", 404);
  if (user.role !== "STUDENT") throw new ApiError("Not a student account", 403);

  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber: user.registrationNumber as string },
    select: {
      id: true,
      registrationNumber: true,
      fullName: true,
      email: true,
      mobileNumber: true,
      dobHash: true,
      dobConfigured: true,
      profileCompleted: true,
      profileCompletedAt: true,
      department: true,
      year: true,
      semester: true,
      section: true,
      group: true,
      academicYear: true,
      batch: true,
      allocations: {
        where: { isActive: true },
        include: {
          faculty: { select: { fullName: true, employeeId: true } },
        },
      },
    },
  });
  if (!studentMaster) throw new ApiError("Student record not found", 404);

  const laboratories = studentMaster.allocations.map((a) => ({
    subjectCode: a.subjectCode,
    subjectName: a.subjectName,
    facultyName: a.faculty.fullName || a.faculty.employeeId,
  }));

  const studentProfile = await prisma.studentProfile.findUnique({
    where: { userId: user.id },
    include: { codingProfile: true },
  });
  const cp = studentProfile?.codingProfile;

  const cleanCompletedAt = sanitizeCompletedAt(studentMaster.profileCompletedAt);
  const rawEmail = studentMaster.email || user.email || null;

  return {
    id: user.id,
    registrationNumber: studentMaster.registrationNumber,
    fullName: studentMaster.fullName,
    email: rawEmail && !isPlaceholderOrGeneratedEmail(rawEmail, studentMaster.registrationNumber) ? rawEmail : null,
    mobileNumber: studentMaster.mobileNumber,
    dobConfigured: studentMaster.dobConfigured,
    profileCompleted: Boolean(studentMaster.profileCompleted),
    profileCompletedAt: cleanCompletedAt,
    emailVerifiedAt: null,
    mobileVerifiedAt: null,
    department: studentMaster.department,
    year: studentMaster.year,
    semester: studentMaster.semester,
    section: studentMaster.section,
    group: studentMaster.group,
    academicYear: studentMaster.academicYear,
    batch: studentMaster.batch,
    leetcode: cp && cp.leetcodeUsername
      ? {
          username: cp.leetcodeUsername,
          profileUrl: cp.leetcodeProfileUrl || `https://leetcode.com/u/${cp.leetcodeUsername}/`,
          easySolved: cp.easySolved,
          mediumSolved: cp.mediumSolved,
          hardSolved: cp.hardSolved,
          totalSolved: cp.totalSolved,
          contestRating: cp.contestRating,
          verificationStatus: cp.verificationStatus,
          verified: cp.verified,
          lastSyncStatus: cp.lastSyncStatus,
          lastSyncedAt: cp.lastSyncedAt,
        }
      : null,
    laboratories,
  };
}

export interface UpdateProfileInput {
  email: string;
  mobileNumber: string;
  leetcodeUsername?: string;
}

export function generateInstitutionalEmail(registrationNumber: string): string {
  return `${registrationNumber.trim().toLowerCase()}@rgmcet.edu.in`;
}

export async function updateStudentProfile(
  userId: string,
  input: UpdateProfileInput
): Promise<StudentProfileData> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, registrationNumber: true },
  });
  if (!user || user.role !== "STUDENT") throw new ApiError("Not a student account", 403);

  const regNo = String(user.registrationNumber || "").trim().toUpperCase();
  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber: regNo },
  });
  if (!studentMaster) throw new ApiError("Student record not found", 404);

  // 1. Validate email strictly (no placeholder or generated emails, no duplicates)
  const emailToSave = validateStudentEmail(input.email, regNo);
  const dupEmail = await prisma.studentMaster.findFirst({
    where: {
      email: { equals: emailToSave, mode: "insensitive" },
      id: { not: studentMaster.id },
      isActive: true,
    },
    select: { id: true },
  });
  if (dupEmail) {
    throw new ApiError("This email address is already registered to another student account.", 409);
  }

  // 2. Validate +91 Indian mobile number strictly
  const mobileNormalized = validateIndianMobile(input.mobileNumber);

  // 3. Ensure StudentProfile exists & validate LeetCode profile synchronously
  const existingSp = await prisma.studentProfile.findUnique({
    where: { userId },
    include: { codingProfile: true },
  });

  const leetcodeInput = String(input.leetcodeUsername || "").trim();
  const alreadyHasLeetCode = Boolean(existingSp?.codingProfile?.leetcodeUsername);

  if (!leetcodeInput && !alreadyHasLeetCode) {
    throw new ApiError("A valid LeetCode profile URL or username is required to complete your profile.", 400);
  }

  let verifiedLeetCode: Awaited<ReturnType<typeof validateAndFetchPublicLeetCodeProfile>> | null = null;
  if (leetcodeInput) {
    const isSameExisting =
      existingSp?.codingProfile?.leetcodeUsername &&
      (leetcodeInput.toLowerCase() === existingSp.codingProfile.leetcodeUsername.toLowerCase() ||
        leetcodeInput.toLowerCase().includes(`/u/${existingSp.codingProfile.leetcodeUsername.toLowerCase()}`));
    if (!isSameExisting || !existingSp?.codingProfile?.lastSyncedAt) {
      verifiedLeetCode = await validateAndFetchPublicLeetCodeProfile(leetcodeInput, userId);
    }
  }

  const now = new Date();
  const completedAt = sanitizeCompletedAt(studentMaster.profileCompletedAt) || now;
  const scoring = verifiedLeetCode ? await getLeetCodeScoringConfig() : null;

  await prisma.$transaction(async (tx) => {
    await tx.studentMaster.update({
      where: { id: studentMaster.id },
      data: {
        email: emailToSave,
        mobileNumber: mobileNormalized,
        profileCompleted: true,
        profileCompletedAt: completedAt,
      },
    });

    const sp = await tx.studentProfile.upsert({
      where: { userId },
      update: { isActive: true, registrationNumber: regNo },
      create: {
        userId,
        registrationNumber: regNo,
        rollNumber: regNo,
        batch: studentMaster.batch || studentMaster.academicYear || "2026-2027",
        isActive: true,
      },
      select: { id: true },
    });

    if (verifiedLeetCode && scoring) {
      const codingPoints =
        verifiedLeetCode.easySolved * scoring.easy +
        verifiedLeetCode.mediumSolved * scoring.medium +
        verifiedLeetCode.hardSolved * scoring.hard;
      const verificationCode = `RGMCSE-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

      await tx.codingProfile.upsert({
        where: { studentId: sp.id },
        create: {
          studentId: sp.id,
          leetcodeUsername: verifiedLeetCode.username,
          leetcodeProfileUrl: verifiedLeetCode.profileUrl,
          easySolved: verifiedLeetCode.easySolved,
          mediumSolved: verifiedLeetCode.mediumSolved,
          hardSolved: verifiedLeetCode.hardSolved,
          totalSolved: verifiedLeetCode.totalSolved,
          codingPoints,
          contestRating: verifiedLeetCode.contestRating,
          contestsAttended: verifiedLeetCode.contestsAttended,
          globalRanking: verifiedLeetCode.globalRanking,
          verificationCode,
          verificationStatus: "PENDING", // Existence checked != ownership verified
          verified: false,
          lastSyncStatus: "SUCCESS",
          lastSyncedAt: now,
          lastSyncError: null,
          isStale: false,
        },
        update: {
          leetcodeUsername: verifiedLeetCode.username,
          leetcodeProfileUrl: verifiedLeetCode.profileUrl,
          easySolved: verifiedLeetCode.easySolved,
          mediumSolved: verifiedLeetCode.mediumSolved,
          hardSolved: verifiedLeetCode.hardSolved,
          totalSolved: verifiedLeetCode.totalSolved,
          codingPoints,
          contestRating: verifiedLeetCode.contestRating,
          contestsAttended: verifiedLeetCode.contestsAttended,
          globalRanking: verifiedLeetCode.globalRanking,
          verificationCode,
          verificationStatus:
            existingSp?.codingProfile?.leetcodeUsername?.toLowerCase() === verifiedLeetCode.username.toLowerCase()
              ? existingSp.codingProfile.verificationStatus
              : "PENDING",
          verified:
            existingSp?.codingProfile?.leetcodeUsername?.toLowerCase() === verifiedLeetCode.username.toLowerCase()
              ? existingSp.codingProfile.verified
              : false,
          lastSyncStatus: "SUCCESS",
          lastSyncedAt: now,
          lastSyncError: null,
          isStale: false,
        },
      });
    }
  });

  await Promise.all([
    invalidateCachePrefix("leaderboard:").catch(() => {}),
    invalidateCachePrefix("hod:").catch(() => {}),
    invalidateCachePrefix("faculty:").catch(() => {}),
    invalidateCachePrefix("student:").catch(() => {}),
    invalidateCachePrefix("placement:").catch(() => {}),
  ]);

  return getStudentProfile(userId);
}

export async function listStudents() {
  const students = await prisma.studentMaster.findMany({
    select: {
      id: true,
      registrationNumber: true,
      fullName: true,
      email: true,
      mobileNumber: true,
      dobConfigured: true,
      profileCompleted: true,
      year: true,
      semester: true,
      section: true,
      group: true,
      department: true,
      academicYear: true,
      batch: true,
      isActive: true,
    },
    orderBy: { registrationNumber: "asc" },
  });
  return students;
}

export async function setStudentStatus(
  registrationNumber: string,
  isActive: boolean
) {
  const student = await prisma.studentMaster.update({
    where: { registrationNumber },
    data: { isActive },
    select: { registrationNumber: true, fullName: true, isActive: true },
  });
  return student;
}

import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { linkStudentLeetCodeProfile } from "./leetcodeSync.service";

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
  laboratories: Array<{ subjectCode: string; subjectName: string; facultyName: string }>;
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

  return {
    id: user.id,
    registrationNumber: studentMaster.registrationNumber,
    fullName: studentMaster.fullName,
    email: studentMaster.email || user.email,
    mobileNumber: studentMaster.mobileNumber,
    dobConfigured: studentMaster.dobConfigured,
    profileCompleted: studentMaster.profileCompleted,
    profileCompletedAt: studentMaster.profileCompletedAt,
    emailVerifiedAt: null,
    mobileVerifiedAt: null,
    department: studentMaster.department,
    year: studentMaster.year,
    semester: studentMaster.semester,
    section: studentMaster.section,
    group: studentMaster.group,
    academicYear: studentMaster.academicYear,
    batch: studentMaster.batch,
    laboratories,
  };
}

export interface UpdateProfileInput {
  email?: string;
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

  const regNo = String(user.registrationNumber || "").trim();
  const institutionalEmail = regNo
    ? generateInstitutionalEmail(regNo)
    : (input.email || "").trim().toLowerCase();

  const emailToSave = (input.email || "").trim().toLowerCase() || institutionalEmail;
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(emailToSave)) {
    throw new ApiError("Invalid email address", 400);
  }

  // Validate Indian mobile number (+91)
  const mobileRaw = input.mobileNumber.replace(/\s/g, "");
  let mobileNormalized = mobileRaw;
  if (mobileNormalized.startsWith("+91")) mobileNormalized = mobileNormalized.slice(3);
  else if (mobileNormalized.startsWith("91") && mobileNormalized.length === 12) mobileNormalized = mobileNormalized.slice(2);
  else if (mobileNormalized.startsWith("0") && mobileNormalized.length === 11) mobileNormalized = mobileNormalized.slice(1);
  const mobileRegex = /^[6-9]\d{9}$/;
  if (!mobileRegex.test(mobileNormalized)) {
    throw new ApiError("Invalid Indian mobile number", 400);
  }
  mobileNormalized = "+91" + mobileNormalized;

  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber: user.registrationNumber as string },
  });
  if (!studentMaster) throw new ApiError("Student record not found", 404);

  const alreadyCompleted = studentMaster.profileCompleted;

  await prisma.studentMaster.update({
    where: { id: studentMaster.id },
    data: {
      email: emailToSave,
      mobileNumber: mobileNormalized,
      profileCompleted: true,
      profileCompletedAt: alreadyCompleted ? studentMaster.profileCompletedAt : new Date(),
    },
  });

  if (input.leetcodeUsername && input.leetcodeUsername.trim()) {
    try {
      await linkStudentLeetCodeProfile(userId, input.leetcodeUsername.trim());
    } catch (err: any) {
      // Surface validation/duplicate errors, but never auto-mark ownership verified
      if (err?.statusCode === 400 || err?.statusCode === 404 || err?.statusCode === 409) {
        throw err;
      }
    }
  }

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

import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";
import { UserRole, LabSessionStatus } from "@prisma/client";

// =============================================================================
// ACADEMIC YEAR
// =============================================================================

export async function createAcademicYear(data: {
  name: string;
  startDate: Date;
  endDate: Date;
  isActive?: boolean;
}) {
  // If setting as active, deactivate others
  if (data.isActive) {
    await prisma.academicYear.updateMany({ data: { isActive: false } });
  }
  return prisma.academicYear.create({ data });
}

export async function listAcademicYears() {
  return prisma.academicYear.findMany({
    orderBy: { name: "desc" },
    include: { _count: { select: { semesters: true, departments: true } } },
  });
}

export async function getAcademicYear(id: string) {
  const year = await prisma.academicYear.findUnique({
    where: { id },
    include: { semesters: true, departments: true },
  });
  if (!year) throw new ApiError("Academic year not found", 404);
  return year;
}

export async function updateAcademicYear(id: string, data: { name?: string; startDate?: Date; endDate?: Date; isActive?: boolean }) {
  if (data.isActive) {
    await prisma.academicYear.updateMany({ data: { isActive: false } });
  }
  return prisma.academicYear.update({ where: { id }, data });
}

// =============================================================================
// SEMESTER
// =============================================================================

export async function createSemester(data: {
  name: string;
  yearId: string;
  startDate: Date;
  endDate: Date;
  isActive?: boolean;
}) {
  if (data.isActive) {
    await prisma.semester.updateMany({ where: { yearId: data.yearId }, data: { isActive: false } });
  }
  return prisma.semester.create({ data });
}

export async function listSemesters(yearId?: string) {
  return prisma.semester.findMany({
    where: yearId ? { yearId } : undefined,
    orderBy: [{ year: { name: "desc" } }, { name: "asc" }],
    include: { year: true, _count: { select: { sections: true } } },
  });
}

// =============================================================================
// DEPARTMENT
// =============================================================================

export async function createDepartment(data: {
  name: string;
  code: string;
  yearId: string;
}) {
  return prisma.department.create({ data });
}

export async function listDepartments(yearId?: string) {
  return prisma.department.findMany({
    where: yearId ? { yearId } : undefined,
    orderBy: { name: "asc" },
    include: { _count: { select: { sections: true, subjects: true, faculty: true, students: true } } },
  });
}

// =============================================================================
// SECTION
// =============================================================================

export async function createSection(data: {
  name: string;
  code: string;
  semesterId: string;
  departmentId: string;
}) {
  return prisma.section.create({ data });
}

export async function listSections(semesterId?: string, departmentId?: string) {
  return prisma.section.findMany({
    where: {
      ...(semesterId ? { semesterId } : {}),
      ...(departmentId ? { departmentId } : {}),
    },
    orderBy: { code: "asc" },
    include: { semester: true, department: true, _count: { select: { students: true } } },
  });
}

// =============================================================================
// SUBJECT
// =============================================================================

export async function createSubject(data: {
  name: string;
  code: string;
  departmentId: string;
  semesterId?: string;
  isLab?: boolean;
  credits?: number;
}) {
  return prisma.subject.create({ data });
}

export async function listSubjects(departmentId?: string, isLab?: boolean) {
  return prisma.subject.findMany({
    where: {
      ...(departmentId ? { departmentId } : {}),
      ...(isLab !== undefined ? { isLab } : {}),
    },
    orderBy: { code: "asc" },
    include: { department: true, _count: { select: { facultyAssignments: true, labSchedules: true } } },
  });
}

// =============================================================================
// FACULTY
// =============================================================================

export async function createFaculty(data: {
  userId: string;
  employeeId: string;
  departmentId: string;
  designation?: string;
}) {
  return prisma.facultyProfile.create({ data });
}

export async function listFaculty(departmentId?: string) {
  return prisma.facultyProfile.findMany({
    where: departmentId ? { departmentId } : undefined,
    orderBy: { employeeId: "asc" },
    include: {
      user: { select: { id: true, email: true, fullName: true, isSuspended: true } },
      department: true,
      _count: { select: { assignments: true, labSchedules: true } },
    },
  });
}

// =============================================================================
// STUDENT
// =============================================================================

export async function createStudent(data: {
  userId: string;
  registrationNumber: string;
  departmentId?: string;
  sectionId?: string;
  semesterId?: string;
  academicYearId?: string;
  rollNumber?: string;
  batch?: string;
}) {
  return prisma.studentProfile.create({ data });
}

export async function listStudents(departmentId?: string, sectionId?: string) {
  return prisma.studentProfile.findMany({
    where: {
      ...(departmentId ? { departmentId } : {}),
      ...(sectionId ? { sectionId } : {}),
    },
    orderBy: { registrationNumber: "asc" },
    include: {
      user: { select: { id: true, email: true, fullName: true, isSuspended: true, role: true } },
      department: true,
      section: true,
      _count: { select: { labParticipants: true, attendance: true } },
    },
  });
}

// =============================================================================
// FACULTY ASSIGNMENT
// =============================================================================

export async function createFacultyAssignment(data: {
  facultyId: string;
  subjectId: string;
  sectionId: string;
  semesterId: string;
  academicYearId: string;
}) {
  return prisma.facultyAssignment.create({ data });
}

export async function listFacultyAssignments(facultyId?: string, sectionId?: string, subjectId?: string) {
  return prisma.facultyAssignment.findMany({
    where: {
      ...(facultyId ? { facultyId } : {}),
      ...(sectionId ? { sectionId } : {}),
      ...(subjectId ? { subjectId } : {}),
    },
    include: {
      faculty: { include: { user: { select: { fullName: true, email: true } } } },
      subject: true,
      section: true,
    },
  });
}

// =============================================================================
// LAB SCHEDULE
// =============================================================================

export async function createLabSchedule(data: {
  title: string;
  description?: string;
  subjectId: string;
  sectionId: string;
  facultyId: string;
  academicYearId: string;
  semesterId: string;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  durationMinutes: number;
  maxMarks?: number;
  permittedLanguages?: string[];
  feedbackRequired?: boolean;
  violationSuspensionThreshold?: number;
  maxSubmissionsPerProblem?: number;
}) {
  return prisma.labSchedule.create({ data });
}

export async function listLabSchedules(facultyId?: string, sectionId?: string, status?: string) {
  return prisma.labSchedule.findMany({
    where: {
      ...(facultyId ? { facultyId } : {}),
      ...(sectionId ? { sectionId } : {}),
      ...(status ? { status: status as LabSessionStatus } : {}),
    },
    orderBy: { scheduledStartAt: "desc" },
    include: {
      subject: true,
      section: true,
      faculty: { include: { user: { select: { fullName: true } } } },
      _count: { select: { labParticipants: true, submissions: true } },
    },
  });
}

export async function getLabSchedule(id: string) {
  const lab = await prisma.labSchedule.findUnique({
    where: { id },
    include: {
      subject: true,
      section: true,
      faculty: { include: { user: true } },
      labQuestions: { include: { question: true }, orderBy: { orderIndex: "asc" } },
      labParticipants: { include: { student: { include: { user: true } } } },
    },
  });
  if (!lab) throw new ApiError("Lab session not found", 404);
  return lab;
}

export async function updateLabScheduleStatus(id: string, status: string, startedAt?: Date, endedAt?: Date) {
  return prisma.labSchedule.update({
    where: { id },
    data: { status: status as LabSessionStatus, startedAt, endedAt, isActive: status === "ACTIVE", isCompleted: status === "COMPLETED" },
  });
}

export async function autoActivateLabs() {
  const now = new Date();
  const labs = await prisma.labSchedule.findMany({
    where: {
      status: "SCHEDULED",
      scheduledStartAt: { lte: now },
    },
  });
  for (const lab of labs) {
    await prisma.labSchedule.update({
      where: { id: lab.id },
      data: { status: "ACTIVE", isActive: true, startedAt: now },
    });
  }
  return labs;
}

export async function autoCompleteLabs() {
  const now = new Date();
  const labs = await prisma.labSchedule.findMany({
    where: {
      status: "ACTIVE",
      scheduledEndAt: { lte: now },
    },
  });
  for (const lab of labs) {
    await prisma.labSchedule.update({
      where: { id: lab.id },
      data: { status: "COMPLETED", isActive: false, isCompleted: true, endedAt: now },
    });
  }
  return labs;
}

export async function assignUserRole(userId: string, role: UserRole) {
  return prisma.user.update({
    where: { id: userId },
    data: { role },
  });
}

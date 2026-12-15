import { Request, Response, NextFunction } from "express";
import * as academicService from "@/services/academic.service";
import { z } from "zod";
import { AuthRequest } from "@/middleware/auth";
import { ApiError } from "@/middleware/error";
import { authorize } from "@/middleware/auth";

const academicYearSchema = z.object({
  name: z.string().min(1),
  startDate: z.string().datetime(),
  endDate: z.string().datetime(),
  isActive: z.boolean().optional(),
});

const semesterSchema = z.object({
  name: z.string().min(1),
  yearId: z.string(),
  startDate: z.string().datetime(),
  endDate: z.string().datetime(),
  isActive: z.boolean().optional(),
});

const departmentSchema = z.object({
  name: z.string().min(1),
  code: z.string().min(1),
  yearId: z.string(),
});

const sectionSchema = z.object({
  name: z.string().min(1),
  code: z.string().min(1),
  semesterId: z.string(),
  departmentId: z.string(),
});

const subjectSchema = z.object({
  name: z.string().min(1),
  code: z.string().min(1),
  departmentId: z.string(),
  semesterId: z.string().optional(),
  isLab: z.boolean().optional(),
  credits: z.number().int().positive().optional(),
});

const facultySchema = z.object({
  userId: z.string(),
  employeeId: z.string(),
  departmentId: z.string(),
  designation: z.string().optional(),
});

const studentSchema = z.object({
  userId: z.string(),
  registrationNumber: z.string().min(1),
  departmentId: z.string().optional(),
  sectionId: z.string().optional(),
  semesterId: z.string().optional(),
  academicYearId: z.string().optional(),
  rollNumber: z.string().optional(),
  batch: z.string().optional(),
});

const facultyAssignmentSchema = z.object({
  facultyId: z.string(),
  subjectId: z.string(),
  sectionId: z.string(),
  semesterId: z.string(),
  academicYearId: z.string(),
});

const labScheduleSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  subjectId: z.string(),
  sectionId: z.string(),
  facultyId: z.string(),
  academicYearId: z.string(),
  semesterId: z.string(),
  scheduledStartAt: z.string().datetime(),
  scheduledEndAt: z.string().datetime(),
  durationMinutes: z.number().int().positive(),
  maxMarks: z.number().int().positive().optional(),
  permittedLanguages: z.array(z.string()).optional(),
  feedbackRequired: z.boolean().optional(),
  violationSuspensionThreshold: z.number().int().positive().optional(),
  maxSubmissionsPerProblem: z.number().int().positive().optional(),
});

const roleSchema = z.object({
  role: z.enum(["ADMIN", "FACULTY", "STUDENT", "SUPER_ADMIN", "CLUB_MEMBER", "CONTEST_LEAD"]),
});

// =============================================================================
// ACADEMIC YEAR
// =============================================================================

export async function createAcademicYear(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = academicYearSchema.parse(req.body);
    const result = await academicService.createAcademicYear({
      ...data,
      startDate: new Date(data.startDate),
      endDate: new Date(data.endDate),
    });
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function listAcademicYears(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await academicService.listAcademicYears();
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function getAcademicYear(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await academicService.getAcademicYear(req.params.id);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function updateAcademicYear(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = academicYearSchema.partial().parse(req.body);
    const updateData: { name?: string; startDate?: Date; endDate?: Date; isActive?: boolean } = {};
    if (data.name) updateData.name = data.name;
    if (data.startDate) updateData.startDate = new Date(data.startDate);
    if (data.endDate) updateData.endDate = new Date(data.endDate);
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    const result = await academicService.updateAcademicYear(req.params.id, updateData);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// =============================================================================
// SEMESTER
// =============================================================================

export async function createSemester(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = semesterSchema.parse(req.body);
    const result = await academicService.createSemester({
      ...data,
      startDate: new Date(data.startDate),
      endDate: new Date(data.endDate),
    });
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function listSemesters(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await academicService.listSemesters(req.query.yearId as string);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// =============================================================================
// DEPARTMENT
// =============================================================================

export async function createDepartment(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = departmentSchema.parse(req.body);
    const result = await academicService.createDepartment(data);
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function listDepartments(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await academicService.listDepartments(req.query.yearId as string);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// =============================================================================
// SECTION
// =============================================================================

export async function createSection(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = sectionSchema.parse(req.body);
    const result = await academicService.createSection(data);
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function listSections(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await academicService.listSections(
      req.query.semesterId as string,
      req.query.departmentId as string
    );
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// =============================================================================
// SUBJECT
// =============================================================================

export async function createSubject(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = subjectSchema.parse(req.body);
    const result = await academicService.createSubject(data);
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function listSubjects(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await academicService.listSubjects(
      req.query.departmentId as string,
      req.query.isLab === "true" ? true : req.query.isLab === "false" ? false : undefined
    );
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// =============================================================================
// FACULTY
// =============================================================================

export async function createFaculty(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = facultySchema.parse(req.body);
    const result = await academicService.createFaculty(data);
    // Assign FACULTY role to the user
    await academicService.assignUserRole(data.userId, "FACULTY");
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function listFaculty(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await academicService.listFaculty(req.query.departmentId as string);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// =============================================================================
// STUDENT
// =============================================================================

export async function createStudent(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = studentSchema.parse(req.body);
    const result = await academicService.createStudent(data);
    // Assign STUDENT role to the user
    await academicService.assignUserRole(data.userId, "STUDENT");
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function listStudents(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await academicService.listStudents(
      req.query.departmentId as string,
      req.query.sectionId as string
    );
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// =============================================================================
// FACULTY ASSIGNMENT
// =============================================================================

export async function createFacultyAssignment(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = facultyAssignmentSchema.parse(req.body);
    const result = await academicService.createFacultyAssignment(data);
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function listFacultyAssignments(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await academicService.listFacultyAssignments(
      req.query.facultyId as string,
      req.query.sectionId as string,
      req.query.subjectId as string
    );
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// =============================================================================
// LAB SCHEDULE
// =============================================================================

export async function createLabSchedule(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = labScheduleSchema.parse(req.body);
    const result = await academicService.createLabSchedule({
      ...data,
      scheduledStartAt: new Date(data.scheduledStartAt),
      scheduledEndAt: new Date(data.scheduledEndAt),
    });
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function listLabSchedules(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await academicService.listLabSchedules(
      req.query.facultyId as string,
      req.query.sectionId as string,
      req.query.status as string
    );
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function getLabSchedule(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await academicService.getLabSchedule(req.params.id);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function updateLabScheduleStatus(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = z.object({
      status: z.enum(["SCHEDULED", "ACTIVE", "COMPLETED", "CANCELLED", "SUSPENDED"]),
      startedAt: z.string().datetime().optional(),
      endedAt: z.string().datetime().optional(),
    }).parse(req.body);
    const result = await academicService.updateLabScheduleStatus(
      req.params.id,
      data.status,
      data.startedAt ? new Date(data.startedAt) : undefined,
      data.endedAt ? new Date(data.endedAt) : undefined
    );
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function setUserRole(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = roleSchema.parse(req.body);
    const result = await academicService.assignUserRole(req.params.userId, data.role);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export const academicController = {
  createAcademicYear,
  listAcademicYears,
  getAcademicYear,
  updateAcademicYear,
  createSemester,
  listSemesters,
  createDepartment,
  listDepartments,
  createSection,
  listSections,
  createSubject,
  listSubjects,
  createFaculty,
  listFaculty,
  createStudent,
  listStudents,
  createFacultyAssignment,
  listFacultyAssignments,
  createLabSchedule,
  listLabSchedules,
  getLabSchedule,
  updateLabScheduleStatus,
  setUserRole,
};

import { Router } from "express";
import {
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
} from "@/controllers/academic.controller";
import { authenticate, requireAuth, authorize } from "@/middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

// =============================================================================
// ACADEMIC YEAR
// =============================================================================
router.get("/academic-years", listAcademicYears);
router.post("/academic-years", authorize("ADMIN", "SUPER_ADMIN"), createAcademicYear);
router.get("/academic-years/:id", getAcademicYear);
router.put("/academic-years/:id", authorize("ADMIN", "SUPER_ADMIN"), updateAcademicYear);

// =============================================================================
// SEMESTER
// =============================================================================
router.get("/semesters", listSemesters);
router.post("/semesters", authorize("ADMIN", "SUPER_ADMIN"), createSemester);

// =============================================================================
// DEPARTMENT
// =============================================================================
router.get("/departments", listDepartments);
router.post("/departments", authorize("ADMIN", "SUPER_ADMIN"), createDepartment);

// =============================================================================
// SECTION
// =============================================================================
router.get("/sections", listSections);
router.post("/sections", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), createSection);

// =============================================================================
// SUBJECT
// =============================================================================
router.get("/subjects", listSubjects);
router.post("/subjects", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), createSubject);

// =============================================================================
// FACULTY
// =============================================================================
router.get("/faculty", listFaculty);
router.post("/faculty", authorize("ADMIN", "SUPER_ADMIN"), createFaculty);

// =============================================================================
// STUDENT
// =============================================================================
router.get("/students", listStudents);
router.post("/students", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), createStudent);

// =============================================================================
// FACULTY ASSIGNMENT
// =============================================================================
router.get("/faculty-assignments", listFacultyAssignments);
router.post("/faculty-assignments", authorize("ADMIN", "SUPER_ADMIN"), createFacultyAssignment);

// =============================================================================
// LAB SCHEDULE
// =============================================================================
router.get("/lab-schedules", listLabSchedules);
router.post("/lab-schedules", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), createLabSchedule);
router.get("/lab-schedules/:id", getLabSchedule);
router.patch("/lab-schedules/:id/status", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), updateLabScheduleStatus);

// =============================================================================
// USER ROLE
// =============================================================================
router.post("/users/:userId/role", authorize("ADMIN", "SUPER_ADMIN"), setUserRole);

export default router;

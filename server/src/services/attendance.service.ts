import { AttendanceStatus } from "@prisma/client";
import ExcelJS from "exceljs";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { invalidateCachePrefix } from "../lib/cache";
import { formatFacultyName } from "../utils/formatters";

function formatIstDate(d: Date | string | null | undefined): string {
  if (!d) return "Not Scheduled";
  const dt = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(dt.getTime())) return "Not Scheduled";
  return (
    dt.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " IST"
  );
}

export interface ConsolidatedAttendanceParams {
  actorId: string;
  actorRole: string;
  subjectCode?: string;
  section?: string;
  group?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}

async function resolveActorFacultyIds(actorId: string): Promise<string[]> {
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: {
      email: true,
      registrationNumber: true,
      facultyProfile: { select: { employeeId: true } },
    },
  });
  if (!actor) return [];
  const or: any[] = [];
  if (actor.email) {
    or.push({ email: { equals: actor.email, mode: "insensitive" } });
    const prefix = actor.email.split("@")[0];
    if (prefix) or.push({ email: { startsWith: `${prefix}@`, mode: "insensitive" } });
  }
  if (actor.facultyProfile?.employeeId) {
    or.push({ employeeId: { equals: actor.facultyProfile.employeeId, mode: "insensitive" } });
  }
  if (actor.registrationNumber) {
    or.push({ employeeId: { equals: actor.registrationNumber, mode: "insensitive" } });
  }
  if (!or.length) return [];
  const fms = await prisma.facultyMaster.findMany({ where: { OR: or }, select: { id: true } });
  return fms.map((f) => f.id);
}

export async function listConsolidatedAttendance(params: ConsolidatedAttendanceParams) {
  const isHod = params.actorRole === "ADMIN" || params.actorRole === "SUPER_ADMIN";
  const safePage = Math.max(1, Number(params.page) || 1);
  const safeLimit = Math.max(1, Math.min(200, Number(params.limit) || 50));

  const allocWhere: any = { isActive: true };
  if (!isHod) {
    const fids = await resolveActorFacultyIds(params.actorId);
    if (fids.length === 0) {
      return emptyAttendancePayload(safePage, safeLimit, isHod);
    }
    allocWhere.facultyId = { in: fids };
  }
  if (params.subjectCode && params.subjectCode !== "ALL") {
    allocWhere.subjectCode = params.subjectCode.toUpperCase();
  }
  if (params.section && params.section !== "ALL") {
    allocWhere.section = params.section.toUpperCase();
  }
  if (params.group && params.group !== "ALL") {
    allocWhere.group = params.group.toUpperCase();
  }
  if (params.search?.trim()) {
    const q = params.search.trim();
    allocWhere.student = {
      OR: [
        { registrationNumber: { contains: q, mode: "insensitive" } },
        { fullName: { contains: q, mode: "insensitive" } },
      ],
    };
  }

  const [allocs, schedules, allAllocsForFilters] = await Promise.all([
    prisma.labAllocation.findMany({
      where: allocWhere,
      include: {
        student: { select: { id: true, registrationNumber: true, fullName: true } },
        faculty: { select: { id: true, title: true, fullName: true, employeeId: true } },
      },
      orderBy: [{ subjectCode: "asc" }, { section: "asc" }, { student: { registrationNumber: "asc" } }],
    }),
    prisma.labSchedule.findMany({
      include: { subject: { select: { code: true, name: true } } },
      orderBy: { scheduledStartAt: "desc" },
      take: 200,
    }),
    prisma.labAllocation.findMany({
      where: isHod ? { isActive: true } : allocWhere.facultyId ? { isActive: true, facultyId: allocWhere.facultyId } : { isActive: true },
      select: { subjectCode: true, section: true, group: true },
    }),
  ]);

  const regNos = Array.from(new Set(allocs.map((a) => a.student.registrationNumber)));
  const profiles = regNos.length
    ? await prisma.studentProfile.findMany({
        where: { registrationNumber: { in: regNos } },
        select: { id: true, registrationNumber: true },
      })
    : [];
  const profileIdByReg = new Map(
    profiles
      .filter((p): p is { id: string; registrationNumber: string } => Boolean(p.registrationNumber))
      .map((p) => [p.registrationNumber.toUpperCase(), p.id])
  );
  const profileIds = profiles.map((p) => p.id);

  const attendanceRows = profileIds.length
    ? await prisma.attendance.findMany({
        where: { studentId: { in: profileIds } },
        include: {
          labSchedule: {
            select: {
              id: true,
              title: true,
              scheduledStartAt: true,
              subject: { select: { code: true, name: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      })
    : [];

  // Map latest attendance per `${studentProfileId}:${subjectCode}` and latest schedule per `${subjectCode}`
  const attByStudentSubj = new Map<string, (typeof attendanceRows)[0]>();
  for (const r of attendanceRows) {
    const sc = (r.labSchedule?.subject?.code || "").toUpperCase();
    const k = `${r.studentId}:${sc}`;
    if (!attByStudentSubj.has(k)) attByStudentSubj.set(k, r);
  }
  const latestScheduleBySubj = new Map<string, (typeof schedules)[0]>();
  for (const s of schedules) {
    const sc = (s.subject?.code || "").toUpperCase();
    if (sc && !latestScheduleBySubj.has(sc)) latestScheduleBySubj.set(sc, s);
  }

  // Build authoritative rows from LabAllocation (NEVER blank/anonymous, NEVER assume Absent/Present!)
  const combined: any[] = [];
  for (const a of allocs) {
    const reg = a.student.registrationNumber;
    const sc = a.subjectCode.toUpperCase();
    const spId = profileIdByReg.get(reg.toUpperCase()) || null;
    const att = spId ? attByStudentSubj.get(`${spId}:${sc}`) : undefined;
    const sched = att?.labSchedule || latestScheduleBySubj.get(sc) || null;
    const status = att ? String(att.status) : "NOT_RECORDED";

    if (params.status && params.status !== "ALL" && status !== params.status.toUpperCase()) {
      continue;
    }

    combined.push({
      id: att?.id || `alloc-${a.id}`,
      attendanceId: att?.id || null,
      studentProfileId: spId,
      registrationNumber: reg,
      studentName: a.student.fullName,
      subjectCode: sc,
      subjectName: a.subjectName || sc,
      section: a.section || "—",
      group: a.group || "—",
      assignedFaculty: a.faculty ? formatFacultyName(a.faculty.title, a.faculty.fullName) : "Unassigned",
      labScheduleId: sched?.id || null,
      labSessionTitle: sched?.title || "Not Scheduled",
      sessionDate: sched?.scheduledStartAt ? new Date(sched.scheduledStartAt).toISOString() : null,
      sessionDateIst: sched?.scheduledStartAt ? formatIstDate(sched.scheduledStartAt) : "Not Scheduled",
      status,
      markedAtIst: att?.markedAt ? formatIstDate(att.markedAt) : att?.createdAt ? formatIstDate(att.createdAt) : "—",
      canEdit: !isHod && Boolean(sched?.id),
    });
  }

  const summary = {
    totalRows: combined.length,
    present: combined.filter((r) => r.status === "PRESENT").length,
    absent: combined.filter((r) => r.status === "ABSENT").length,
    late: combined.filter((r) => r.status === "LATE").length,
    excused: combined.filter((r) => r.status === "EXCUSED").length,
    notRecorded: combined.filter((r) => r.status === "NOT_RECORDED").length,
    notScheduled: combined.filter((r) => r.labSessionTitle === "Not Scheduled").length,
  };

  const filters = {
    subjects: Array.from(new Set(allAllocsForFilters.map((x) => x.subjectCode).filter(Boolean))).sort(),
    sections: Array.from(new Set(allAllocsForFilters.map((x) => x.section).filter(Boolean))).sort(),
    groups: Array.from(new Set(allAllocsForFilters.map((x) => x.group).filter(Boolean))).sort(),
  };

  const start = (safePage - 1) * safeLimit;
  return {
    rows: combined.slice(start, start + safeLimit).map((r, idx) => ({ ...r, sNo: start + idx + 1 })),
    summary,
    filters,
    isHodReadOnly: isHod,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: combined.length,
      totalPages: Math.max(1, Math.ceil(combined.length / safeLimit)),
    },
  };
}

function emptyAttendancePayload(page: number, limit: number, isHod: boolean) {
  return {
    rows: [],
    summary: { totalRows: 0, present: 0, absent: 0, late: 0, excused: 0, notRecorded: 0, notScheduled: 0 },
    filters: { subjects: [], sections: [], groups: [] },
    isHodReadOnly: isHod,
    pagination: { page, limit, total: 0, totalPages: 1 },
  };
}

export async function markStudentAttendance(params: {
  actorId: string;
  actorRole: string;
  registrationNumber: string;
  subjectCode: string;
  labScheduleId: string;
  status: AttendanceStatus;
  reason?: string;
}) {
  if (params.actorRole !== "FACULTY") {
    throw new ApiError("Only assigned faculty can mark or edit laboratory attendance.", 403);
  }
  const fids = await resolveActorFacultyIds(params.actorId);
  if (!fids.length) throw new ApiError("Faculty allocation profile not found.", 403);

  const reg = params.registrationNumber.trim().toUpperCase();
  const sc = params.subjectCode.trim().toUpperCase();
  const assigned = await prisma.labAllocation.findFirst({
    where: {
      isActive: true,
      facultyId: { in: fids },
      subjectCode: sc,
      student: { registrationNumber: reg },
    },
    select: { id: true },
  });
  if (!assigned) {
    throw new ApiError("You are not assigned to this student's subject allocation.", 403);
  }

  const user = await prisma.user.findFirst({
    where: { registrationNumber: reg, deletedAt: null },
    select: { id: true, studentProfile: { select: { id: true } } },
  });
  if (!user) throw new ApiError("Student account not found.", 404);
  let studentProfileId = user.studentProfile?.id;
  if (!studentProfileId) {
    const sp = await prisma.studentProfile.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id, registrationNumber: reg },
      select: { id: true },
    });
    studentProfileId = sp.id;
  }

  const now = new Date();
  const saved = await prisma.attendance.upsert({
    where: { labScheduleId_studentId: { labScheduleId: params.labScheduleId, studentId: studentProfileId } },
    create: {
      labScheduleId: params.labScheduleId,
      studentId: studentProfileId,
      status: params.status,
      markedBy: params.actorId,
      markedAt: now,
      reason: params.reason?.trim() || null,
    },
    update: {
      status: params.status,
      markedBy: params.actorId,
      markedAt: now,
      isCorrected: true,
      correctionReason: params.reason?.trim() || "Updated by assigned faculty",
      correctedAt: now,
    },
  });

  await Promise.all([
    invalidateCachePrefix("hod:"),
    invalidateCachePrefix("faculty:"),
    invalidateCachePrefix("portal:"),
  ]).catch(() => {});

  return saved;
}

export async function exportAttendanceBuffer(
  params: ConsolidatedAttendanceParams,
  format: "csv" | "xlsx" = "xlsx"
) {
  const data = await listConsolidatedAttendance({ ...params, page: 1, limit: 2000 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Attendance");
  ws.columns = [
    { header: "S.No.", key: "sNo", width: 8 },
    { header: "Registration Number", key: "registrationNumber", width: 18 },
    { header: "Student Name", key: "studentName", width: 26 },
    { header: "Subject", key: "subjectCode", width: 10 },
    { header: "Section", key: "section", width: 10 },
    { header: "Group", key: "group", width: 8 },
    { header: "Assigned Faculty", key: "assignedFaculty", width: 26 },
    { header: "Lab Session", key: "labSessionTitle", width: 26 },
    { header: "Session Date (IST)", key: "sessionDateIst", width: 24 },
    { header: "Attendance Status", key: "status", width: 16 },
  ];
  for (const r of data.rows) {
    ws.addRow({
      ...r,
      status: r.status === "NOT_RECORDED" ? "Not Recorded" : r.status,
    });
  }
  if (format === "csv") {
    return {
      buffer: Buffer.from(await wb.csv.writeBuffer()),
      mimeType: "text/csv; charset=utf-8",
      filename: "RGMCSE_Attendance_Report.csv",
    };
  }
  return {
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    filename: "RGMCSE_Attendance_Report.xlsx",
  };
}

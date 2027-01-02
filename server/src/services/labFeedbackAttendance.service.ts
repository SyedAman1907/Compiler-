import { AttendanceStatus, LabSessionStatus, Prisma } from "@prisma/client";
import PDFDocument from "pdfkit";
import type { Server as IOServer } from "socket.io";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { logger } from "../lib/logger";
import {
  acquireSchedulerLock,
  buildOccurrenceKey,
  computeFairSessionMetrics,
  releaseSchedulerLock,
} from "./labLifecycle.service";
import {
  emitLabSessionUpdated,
  isSessionActiveStatus,
  isSessionEndedStatus,
} from "./labSessionAccess.service";

let ioRef: IOServer | null = null;
let schedulerInterval: NodeJS.Timeout | null = null;

export function setLabSchedulerIo(io: IOServer | null) {
  ioRef = io;
}

function formatIstTimestamp(date: Date): string {
  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/**
 * Resolve UTC timestamps from Asia/Kolkata date + HH:mm strings if provided,
 * or accept ISO strings directly. Default feedbackOpensAt = end - 5 minutes.
 */
export function resolveScheduleTimestamps(input: {
  scheduledStartAt?: string;
  scheduledEndAt?: string;
  labDate?: string; // YYYY-MM-DD in Asia/Kolkata
  startTime?: string; // HH:mm in Asia/Kolkata
  endTime?: string; // HH:mm in Asia/Kolkata
  feedbackOpensAt?: string;
  feedbackClosesAt?: string;
}) {
  let start: Date;
  let end: Date;

  if (input.scheduledStartAt && input.scheduledEndAt) {
    start = new Date(input.scheduledStartAt);
    end = new Date(input.scheduledEndAt);
  } else if (input.labDate && input.startTime && input.endTime) {
    start = new Date(`${input.labDate}T${input.startTime}:00+05:30`);
    end = new Date(`${input.labDate}T${input.endTime}:00+05:30`);
  } else {
    throw new ApiError("Laboratory start and end times are required", 400);
  }

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new ApiError("Invalid date/time format", 400);
  }
  if (end.getTime() <= start.getTime()) {
    throw new ApiError("Laboratory end time must be after start time", 400);
  }

  const defaultOpen = new Date(end.getTime() - 5 * 60 * 1000);
  const defaultClose = new Date(end.getTime() + 15 * 60 * 1000);

  const feedbackOpensAt = input.feedbackOpensAt ? new Date(input.feedbackOpensAt) : defaultOpen;
  const feedbackClosesAt = input.feedbackClosesAt ? new Date(input.feedbackClosesAt) : defaultClose;

  if (Number.isNaN(feedbackOpensAt.getTime()) || Number.isNaN(feedbackClosesAt.getTime())) {
    throw new ApiError("Invalid feedback window timestamps", 400);
  }
  if (feedbackClosesAt.getTime() <= feedbackOpensAt.getTime()) {
    throw new ApiError("Feedback closing time must be after opening time", 400);
  }

  const durationMinutes = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000));
  return { start, end, feedbackOpensAt, feedbackClosesAt, durationMinutes };
}

export async function getHodLabScheduleOptions(actor?: { id: string; role: string }) {
  // Ensure baseline AcademicYear, Department, Semesters (2-2, 3-2), Sections, and FacultyProfiles
  // are reconciled with official StudentMaster / LabAllocation / User(FACULTY) records.
  let activeYear = await prisma.academicYear.findFirst({ where: { isActive: true }, orderBy: { startDate: "desc" } });
  if (!activeYear) {
    activeYear = await prisma.academicYear.upsert({
      where: { name: "2026-2027" },
      update: { isActive: true },
      create: {
        name: "2026-2027",
        startDate: new Date("2026-06-01T00:00:00+05:30"),
        endDate: new Date("2027-05-31T23:59:59+05:30"),
        isActive: true,
      },
    });
  }

  let cseDept = await prisma.department.findFirst({ where: { code: "CSE" } });
  if (!cseDept) {
    cseDept = await prisma.department.create({
      data: {
        name: "Computer Science and Engineering",
        code: "CSE",
        year: { connect: { id: activeYear.id } },
        isActive: true,
      },
    });
  }

  const desiredSemesters = [
    { name: "3-2 — III B.Tech, II Semester", code: "3-2", yearNum: 3, semNum: 2, isActive: true },
    { name: "2-2 — II B.Tech, II Semester", code: "2-2", yearNum: 2, semNum: 2, isActive: true },
  ];
  for (const ds of desiredSemesters) {
    const exists = await prisma.semester.findFirst({
      where: { yearId: activeYear.id, name: ds.name },
    });
    if (!exists) {
      await prisma.semester.create({
        data: {
          name: ds.name,
          yearId: activeYear.id,
          startDate: activeYear.startDate,
          endDate: activeYear.endDate,
          isActive: ds.isActive,
        },
      });
    }
  }

  // Reconcile Sections from confirmed LabAllocation rows (never StudentMaster.section!)
  const [officialAllocations, facultyUsers, facultyAssignments] = await Promise.all([
    prisma.labAllocation.findMany({
      where: { isActive: true },
      include: {
        faculty: { select: { id: true, fullName: true, email: true, employeeId: true } },
      },
    }),
    prisma.user.findMany({
      where: { role: "FACULTY", status: "ACTIVE" },
      select: { id: true, fullName: true, email: true, registrationNumber: true },
      orderBy: { fullName: "asc" },
    }),
    prisma.facultySubjectAssignment.findMany({
      where: { isActive: true },
      select: { facultyId: true, subjectCode: true, subjectName: true, labSection: true, labGroup: true, year: true, semester: true },
    }),
  ]);

  const primarySem = await prisma.semester.findFirst({
    where: { yearId: activeYear.id, name: { startsWith: "3-2" } },
  }) || (await prisma.semester.findFirst({ where: { yearId: activeYear.id } }));

  const discoveredCodes = [
    ...officialAllocations.map((a) => String(a.section || "").trim().toUpperCase()),
    ...facultyAssignments.map((fa) => String(fa.labSection || "").trim().toUpperCase()),
  ].filter(Boolean);
  const sectionCodes = Array.from(
    new Set(["A1", "A2", "A3", "A4", "A5", "A6", ...discoveredCodes])
  ).sort();

  if (primarySem) {
    for (const code of sectionCodes) {
      const exists = await prisma.section.findFirst({
        where: { departmentId: cseDept.id, code },
      });
      if (!exists) {
        await prisma.section.create({
          data: {
            name: `Section ${code}`,
            code,
            departmentId: cseDept.id,
            semesterId: primarySem.id,
            isActive: true,
          },
        });
      }
    }
  }

  for (const fu of facultyUsers) {
    const existingFp = await prisma.facultyProfile.findUnique({ where: { userId: fu.id } });
    if (!existingFp) {
      const empId = fu.registrationNumber || `FAC-${fu.id.slice(0, 6).toUpperCase()}`;
      await prisma.facultyProfile.upsert({
        where: { employeeId: empId },
        update: { userId: fu.id, isActive: true },
        create: {
          userId: fu.id,
          employeeId: empId,
          departmentId: cseDept.id,
          designation: "Faculty",
          isActive: true,
        },
      });
    }
  }

  const [academicYears, departments, semesters, subjects, sections, faculty] = await Promise.all([
    prisma.academicYear.findMany({ orderBy: { startDate: "desc" } }),
    prisma.department.findMany({ where: { isActive: true }, orderBy: { code: "asc" } }),
    prisma.semester.findMany({ orderBy: { name: "desc" } }),
    prisma.subject.findMany({ where: { isActive: true }, orderBy: { code: "asc" } }),
    prisma.section.findMany({ where: { isActive: true }, orderBy: { code: "asc" } }),
    prisma.facultyProfile.findMany({
      where: { isActive: true, user: { status: "ACTIVE", deletedAt: null } },
      include: { user: { select: { id: true, fullName: true, email: true } } },
      orderBy: { employeeId: "asc" },
    }),
  ]);

  // Build eligible student counts strictly from confirmed active LabAllocation rows
  const countMap = new Map<string, number>();
  for (const a of officialAllocations) {
    const sec = String(a.section || "").trim().toUpperCase();
    const grp = String(a.group || "").trim().toUpperCase();
    const subj = String(a.subjectCode || "").trim().toUpperCase();
    const yr = a.year ?? 3;
    const sem = a.semester ?? 2;
    if (!sec) continue;
    const key = `${yr}-${sem}:${subj}:${sec}:${grp}`;
    countMap.set(key, (countMap.get(key) || 0) + 1);
    const allKey = `${yr}-${sem}:${subj}:${sec}:ALL`;
    countMap.set(allKey, (countMap.get(allKey) || 0) + 1);
    const legacyKey = `${yr}-${sem}:${sec}:${grp}`;
    countMap.set(legacyKey, (countMap.get(legacyKey) || 0) + 1);
    const legacyAllKey = `${yr}-${sem}:${sec}:ALL`;
    countMap.set(legacyAllKey, (countMap.get(legacyAllKey) || 0) + 1);
  }

  const isFacultyActor = String(actor?.role || "").toUpperCase() === "FACULTY";
  const matchedFacultyProfile = isFacultyActor
    ? faculty.find((f) => f.userId === actor?.id) || null
    : null;

  const subjectByCode = new Map(subjects.map((s) => [s.code.toUpperCase(), s]));
  const filteredAllocations = officialAllocations
    .filter((a) => !isFacultyActor || a.faculty?.email?.toLowerCase() === matchedFacultyProfile?.user?.email?.toLowerCase())
    .map((a) => {
      const sec = String(a.section || "").trim().toUpperCase();
      const grp = String(a.group || "All").trim();
      const grpKey = grp.toUpperCase() === "ALL" ? "ALL" : grp.replace(/^GROUP\s*/i, "").toUpperCase();
      const subj = String(a.subjectCode || "").trim().toUpperCase();
      const yr = a.year ?? 3;
      const sem = a.semester ?? 2;
      const sub = subjectByCode.get(subj);
      return {
        id: a.id,
        facultyUserId: a.facultyId,
        facultyName: a.faculty?.fullName || "Faculty",
        subjectId: sub?.id || "",
        subjectCode: a.subjectCode || "",
        subjectName: a.subjectName || sub?.name || "",
        section: sec,
        group: grp,
        year: yr,
        semester: sem,
        semCode: `${yr}-${sem}`,
        eligibleStudentCount: countMap.get(`${yr}-${sem}:${subj}:${sec}:${grpKey}`) || 0,
      };
    });

  const allowedSubjectIds = new Set(filteredAllocations.map((a) => a.subjectId).filter(Boolean));
  const allowedSectionCodes = new Set(filteredAllocations.map((a) => a.section));

  return {
    academicYears: academicYears.map((y) => ({ ...y, label: y.name })),
    departments,
    semesters: semesters.map((s) => ({
      ...s,
      label: s.name,
      code: s.name.startsWith("2-2") ? "2-2" : "3-2",
    })),
    subjects: isFacultyActor && allowedSubjectIds.size > 0
      ? subjects.filter((s) => allowedSubjectIds.has(s.id))
      : subjects,
    sections: isFacultyActor && allowedSectionCodes.size > 0
      ? sections.filter((s) => allowedSectionCodes.has(String(s.code).toUpperCase()))
      : sections,
    faculty: isFacultyActor && matchedFacultyProfile ? [matchedFacultyProfile] : faculty,
    lockedFacultyId: matchedFacultyProfile?.id || null,
    allocations: filteredAllocations,
    studentCounts: Object.fromEntries(countMap.entries()),
  };
}

export async function listHodLabSchedules(
  filters?: { status?: string; sectionId?: string },
  actor?: { id: string; role: string }
) {
  const where: any = {};
  if (filters?.status) where.status = filters.status;
  if (filters?.sectionId) where.sectionId = filters.sectionId;

  const isFaculty = String(actor?.role || "").toUpperCase() === "FACULTY";
  if (isFaculty && actor?.id) {
    const fp = await prisma.facultyProfile.findUnique({ where: { userId: actor.id }, select: { id: true } });
    if (!fp) return [];
    where.facultyId = fp.id;
  }

  const schedules = await prisma.labSchedule.findMany({
    where,
    include: {
      subject: { select: { id: true, code: true, name: true } },
      section: { select: { id: true, name: true, code: true } },
      semester: { select: { id: true, name: true } },
      academicYear: { select: { id: true, name: true } },
      faculty: {
        select: {
          id: true,
          employeeId: true,
          user: { select: { fullName: true, email: true } },
        },
      },
      feedbackForms: {
        select: { id: true, _count: { select: { responses: true } } },
      },
      _count: { select: { labParticipants: true, attendance: true } },
    },
    orderBy: { scheduledStartAt: "desc" },
    take: 100,
  });

  return schedules;
}

export async function checkLabScheduleConflicts(params: {
  facultyId: string;
  sectionId: string;
  groupName?: string | null;
  start: Date;
  end: Date;
  excludeScheduleId?: string;
}) {
  const grp = (params.groupName || "All").trim().toUpperCase();
  const overlapping = await prisma.labSchedule.findMany({
    where: {
      id: params.excludeScheduleId ? { not: params.excludeScheduleId } : undefined,
      isSuperseded: false,
      status: { notIn: [LabSessionStatus.CANCELLED, LabSessionStatus.RESCHEDULED] },
      scheduledStartAt: { lt: params.end },
      scheduledEndAt: { gt: params.start },
      OR: [{ facultyId: params.facultyId }, { sectionId: params.sectionId }],
    },
    select: {
      id: true,
      title: true,
      facultyId: true,
      sectionId: true,
      groupName: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
    },
  });
  return overlapping.filter((o) => {
    if (o.facultyId === params.facultyId) return true;
    const oGrp = (o.groupName || "All").trim().toUpperCase();
    return grp === "ALL" || oGrp === "ALL" || grp === oGrp;
  });
}

async function resolveEligibleStudentProfiles(
  sectionId: string,
  groupName?: string | null,
  subjectId?: string | null
) {
  const sec = await prisma.section.findUnique({ where: { id: sectionId }, select: { code: true } });
  if (!sec?.code) return [];
  const grpClean = (groupName || "").trim();
  const isAll = !grpClean || grpClean.toLowerCase() === "all";
  const grpLetter = grpClean.replace(/^(group|batch)\s*/i, "").trim().toUpperCase();

  let subjectCode: string | null = null;
  if (subjectId) {
    const sub = await prisma.subject.findUnique({ where: { id: subjectId }, select: { code: true } });
    if (sub?.code) subjectCode = sub.code.trim().toUpperCase();
  }

  // Strictly use confirmed active LabAllocation rows — never academic StudentMaster.section!
  const allocs = await prisma.labAllocation.findMany({
    where: {
      isActive: true,
      section: { equals: sec.code.trim().toUpperCase(), mode: "insensitive" },
      ...(subjectCode ? { subjectCode: { equals: subjectCode, mode: "insensitive" } } : {}),
      ...(isAll ? {} : { group: grpLetter as any }),
    },
    select: { student: { select: { registrationNumber: true } } },
  });
  const regNos = Array.from(new Set(allocs.map((a) => a.student.registrationNumber).filter(Boolean)));
  if (regNos.length === 0) return [];
  return prisma.studentProfile.findMany({
    where: { registrationNumber: { in: regNos }, isActive: true },
    select: { id: true, registrationNumber: true },
  });
}

export async function createHodLabSchedule(
  actorUserId: string,
  payload: {
    title: string;
    description?: string;
    academicYearId: string;
    semesterId: string;
    subjectId: string;
    sectionId: string;
    facultyId?: string;
    groupName?: string;
    weekNumber?: number | null;
    scheduledStartAt?: string;
    scheduledEndAt?: string;
    labDate?: string;
    startTime?: string;
    endTime?: string;
    feedbackOpensAt?: string;
    feedbackClosesAt?: string;
    attendancePolicy?: string;
  },
  actorRole?: string
) {
  if (!payload.title?.trim()) throw new ApiError("Laboratory title is required", 400);
  if (!payload.academicYearId || !payload.semesterId || !payload.subjectId || !payload.sectionId) {
    throw new ApiError("Academic year, semester, subject, and section are required", 400);
  }

  let resolvedFacultyId = payload.facultyId;
  const isFacultyActor = String(actorRole || "").toUpperCase() === "FACULTY";
  if (isFacultyActor) {
    const fp = await prisma.facultyProfile.findUnique({ where: { userId: actorUserId }, select: { id: true } });
    if (!fp) throw new ApiError("Faculty profile not found. Contact HOD to verify your account.", 403);
    resolvedFacultyId = fp.id;
  }
  if (!resolvedFacultyId) {
    throw new ApiError("Assigned faculty is required", 400);
  }

  const times = resolveScheduleTimestamps(payload);

  // Prevent duplicate / overlapping sessions for the same faculty or section+group time slot
  const conflicts = await checkLabScheduleConflicts({
    facultyId: resolvedFacultyId,
    sectionId: payload.sectionId,
    groupName: payload.groupName,
    start: times.start,
    end: times.end,
  });
  if (conflicts.length > 0) {
    const c = conflicts[0];
    throw new ApiError(
      `A laboratory session ("${c.title}") already exists for this faculty/section during the selected time slot.`,
      409
    );
  }

  const now = new Date();
  let initialStatus: LabSessionStatus = LabSessionStatus.SCHEDULED;
  if (now >= times.feedbackClosesAt) {
    initialStatus = LabSessionStatus.ENDED;
  } else if (now >= times.feedbackOpensAt) {
    initialStatus = LabSessionStatus.FEEDBACK_OPEN;
  } else if (now >= times.start) {
    initialStatus = LabSessionStatus.ACTIVE;
  }

  const parsedWeek =
    payload.weekNumber !== undefined && payload.weekNumber !== null && Number.isFinite(Number(payload.weekNumber))
      ? Math.max(1, Math.trunc(Number(payload.weekNumber)))
      : null;

  // Resolve eligible students OUTSIDE the transaction so remote DB latency never expires the 5s Prisma timeout!
  const eligibleStudents = await resolveEligibleStudentProfiles(payload.sectionId, payload.groupName, payload.subjectId);

  const created = await prisma.$transaction(async (tx) => {
    const schedule = await tx.labSchedule.create({
      data: {
        title: payload.title.trim(),
        description: payload.description?.trim() || null,
        subjectId: payload.subjectId,
        sectionId: payload.sectionId,
        facultyId: resolvedFacultyId!,
        academicYearId: payload.academicYearId,
        semesterId: payload.semesterId,
        weekNumber: parsedWeek,
        scheduledStartAt: times.start,
        scheduledEndAt: times.end,
        feedbackOpensAt: times.feedbackOpensAt,
        feedbackClosesAt: times.feedbackClosesAt,
        durationMinutes: times.durationMinutes,
        timezone: "Asia/Kolkata",
        groupName: payload.groupName?.trim() || null,
        attendancePolicy: payload.attendancePolicy || "FEEDBACK_MARKED",
        feedbackRequired: true,
        status: initialStatus,
        isActive: isSessionActiveStatus(initialStatus),
        isCompleted: false,
        startedAt: initialStatus === LabSessionStatus.ACTIVE ? now : null,
        endedAt: initialStatus === LabSessionStatus.ENDED ? now : null,
      },
    });

    await tx.feedbackForm.create({
      data: {
        labScheduleId: schedule.id,
        title: `${schedule.title} — Laboratory Feedback`,
        description: "Automatic end-of-lab student feedback and attendance verification.",
        isMandatory: true,
        isAnonymous: false,
        isActive: true,
      },
    });

    if (eligibleStudents.length > 0) {
      await tx.labParticipant.createMany({
        data: eligibleStudents.map((s) => ({
          labScheduleId: schedule.id,
          studentId: s.id,
          registrationNumber: s.registrationNumber || s.id.slice(0, 12),
          status: initialStatus,
        })),
        skipDuplicates: true,
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: actorUserId,
        action: "LAB_SCHEDULE_CREATED",
        resource: "LabSchedule",
        resourceId: schedule.id,
        details: {
          title: schedule.title,
          sectionId: schedule.sectionId,
          groupName: schedule.groupName,
          eligibleCount: eligibleStudents.length,
          feedbackOpensAt: times.feedbackOpensAt.toISOString(),
          feedbackClosesAt: times.feedbackClosesAt.toISOString(),
        },
      },
    });

    return schedule;
  }, { maxWait: 10000, timeout: 25000 });

  if (initialStatus === LabSessionStatus.FEEDBACK_OPEN) {
    await notifyEligibleStudentsFeedbackOpen(created.id).catch(() => undefined);
  }
  await emitLabSessionUpdated(created.id, "CREATED").catch(() => undefined);

  return created;
}

const ALLOWED_LAB_TRANSITIONS: Record<string, string[]> = {
  SCHEDULED: ["ACTIVE", "ONGOING", "FEEDBACK_OPEN", "ENDED", "CANCELLED"],
  ACTIVE: ["PAUSED", "FEEDBACK_OPEN", "ENDED", "COMPLETED", "CANCELLED"],
  ONGOING: ["PAUSED", "FEEDBACK_OPEN", "ENDED", "COMPLETED", "CANCELLED"],
  PAUSED: ["ACTIVE", "ONGOING", "ENDED", "CANCELLED"],
  FEEDBACK_OPEN: ["ENDED", "COMPLETED", "CANCELLED"],
  ENDED: ["ENDED"], // idempotent only; never reopen automatically
  COMPLETED: ["COMPLETED"],
  MISSED: ["COMPLETED", "ENDED"],
  CANCELLED: ["CANCELLED"],
  RESCHEDULED: ["RESCHEDULED"],
};

export async function updateLabScheduleStatus(
  scheduleId: string,
  actorUserId: string,
  status: LabSessionStatus,
  actorRole?: string
) {
  const existing = await prisma.labSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      faculty: { select: { userId: true } },
      _count: { select: { submissions: true, attendance: true } },
    },
  });
  if (!existing) throw new ApiError("Laboratory session not found", 404);

  const role = String(actorRole || "").toUpperCase();
  const isHod = role === "ADMIN" || role === "SUPER_ADMIN";
  if (role === "FACULTY" && existing.faculty?.userId !== actorUserId && !isHod) {
    throw new ApiError("You can only manage laboratory sessions assigned to you", 403);
  }

  const next = String(status || "").toUpperCase() as LabSessionStatus;
  if (!ALLOWED_LAB_TRANSITIONS[next]) {
    throw new ApiError(`Invalid laboratory session status: ${status}`, 400);
  }

  // Idempotent END: never throw or overwrite endedAt on duplicate clicks
  if (next === LabSessionStatus.ENDED && (existing.status === LabSessionStatus.ENDED || existing.status === LabSessionStatus.COMPLETED)) {
    return { ...existing, alreadyEnded: true };
  }

  const allowed = ALLOWED_LAB_TRANSITIONS[existing.status] || [];
  if (!allowed.includes(next)) {
    throw new ApiError(
      `Cannot transition laboratory session from ${existing.status} to ${next}.`,
      409
    );
  }

  const now = new Date();
  const isActivating = next === LabSessionStatus.ACTIVE || next === LabSessionStatus.ONGOING || next === LabSessionStatus.FEEDBACK_OPEN;
  const isEnding = next === LabSessionStatus.ENDED || next === LabSessionStatus.COMPLETED;

  let hasActivity = existing.deliveryVerified || existing._count.submissions > 0 || existing._count.attendance > 0;
  if (isEnding && !hasActivity) {
    const [checkedInCount, feedbackCount] = await Promise.all([
      prisma.labParticipant.count({ where: { labScheduleId: scheduleId, checkInAt: { not: null } } }),
      prisma.feedbackResponse.count({ where: { labScheduleId: scheduleId } }),
    ]);
    hasActivity = checkedInCount > 0 || feedbackCount > 0;
  }

  const updated = await prisma.labSchedule.update({
    where: { id: scheduleId },
    data: {
      status: next,
      isActive: isActivating,
      isCompleted: next === LabSessionStatus.COMPLETED || (next === LabSessionStatus.ENDED && hasActivity),
      startedAt: isActivating ? existing.startedAt || now : existing.startedAt,
      endedAt: isEnding ? existing.endedAt || now : existing.endedAt,
    },
  });

  if (isEnding) {
    await prisma.feedbackForm.updateMany({
      where: { labScheduleId: scheduleId },
      data: { isActive: false },
    }).catch(() => undefined);
  }

  await prisma.auditLog.create({
    data: {
      actorId: actorUserId,
      action: next === LabSessionStatus.ENDED ? "LAB_SESSION_ENDED" : next === LabSessionStatus.PAUSED ? "LAB_SESSION_PAUSED" : "LAB_SCHEDULE_STATUS_UPDATED",
      resource: "LabSchedule",
      resourceId: scheduleId,
      details: { previous: existing.status, next, endedAt: updated.endedAt?.toISOString() || null },
    },
  });

  if (next === LabSessionStatus.FEEDBACK_OPEN) {
    await notifyEligibleStudentsFeedbackOpen(scheduleId).catch(() => undefined);
  } else if (next === LabSessionStatus.COMPLETED || (next === LabSessionStatus.ENDED && hasActivity)) {
    await finalizeAbsencesForSchedule(scheduleId).catch(() => undefined);
  }

  const emitEvent =
    next === LabSessionStatus.ENDED || next === LabSessionStatus.COMPLETED
      ? "ENDED"
      : next === LabSessionStatus.PAUSED
      ? "PAUSED"
      : next === LabSessionStatus.CANCELLED
      ? "CANCELLED"
      : existing.status === LabSessionStatus.PAUSED && isActivating
      ? "RESUMED"
      : isActivating
      ? "STARTED"
      : "UPDATED";

  await emitLabSessionUpdated(scheduleId, emitEvent).catch(() => undefined);

  return { ...updated, alreadyEnded: false };
}

async function isSystemOutageActive(): Promise<boolean> {
  const recentCritical = await prisma.systemHealthEvent.findFirst({
    where: {
      resolvedAt: null,
      severity: "CRITICAL",
      createdAt: { gte: new Date(Date.now() - 30 * 60 * 1000) },
    },
    select: { id: true },
  });
  return Boolean(recentCritical);
}

async function notifyEligibleStudentsFeedbackOpen(scheduleId: string) {
  const schedule = await prisma.labSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      subject: { select: { name: true, code: true } },
      feedbackForms: { where: { isActive: true }, take: 1 },
      labParticipants: {
        include: { student: { select: { userId: true } } },
      },
    },
  });
  if (!schedule || !schedule.feedbackForms[0]) return;

  const userIds = schedule.labParticipants.map((p) => p.student.userId).filter(Boolean);
  if (userIds.length === 0) return;

  await prisma.notification.createMany({
    data: userIds.map((uid) => ({
      userId: uid,
      type: "INFO",
      title: `Lab Feedback Open: ${schedule.title}`,
      content: `Feedback for ${schedule.subject.code} (${schedule.title}) is now open. Submit before ${formatIstTimestamp(schedule.feedbackClosesAt || schedule.scheduledEndAt)} IST.`,
      link: "/student/labs",
    })),
    skipDuplicates: true,
  });

  for (const uid of userIds) {
    ioRef?.to(`user:${uid}`).emit("lab:feedback:open", {
      labScheduleId: schedule.id,
      feedbackFormId: schedule.feedbackForms[0].id,
      title: schedule.title,
      subjectName: schedule.subject.name,
      feedbackClosesAt: schedule.feedbackClosesAt,
    });
  }
}

async function finalizeAbsencesForSchedule(scheduleId: string) {
  if (await isSystemOutageActive()) {
    logger.warn("[LabScheduler] Skipping automatic absences due to active system outage", { scheduleId });
    return;
  }

  const schedule = await prisma.labSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      feedbackForms: { where: { isActive: true }, take: 1 },
      labParticipants: { select: { studentId: true } },
    },
  });
  if (
    !schedule ||
    schedule.attendancePolicy === "MANUAL" ||
    schedule.status === LabSessionStatus.CANCELLED ||
    schedule.status === LabSessionStatus.RESCHEDULED ||
    schedule.status === LabSessionStatus.MISSED ||
    schedule.isSuperseded
  ) {
    return;
  }

  const formId = schedule.feedbackForms[0]?.id;
  const submittedStudentIds = formId
    ? new Set(
        (
          await prisma.feedbackResponse.findMany({
            where: { feedbackFormId: formId },
            select: { studentId: true },
          })
        ).map((r) => r.studentId)
      )
    : new Set<string>();

  const existingAttendanceIds = new Set(
    (
      await prisma.attendance.findMany({
        where: { labScheduleId: scheduleId },
        select: { studentId: true },
      })
    ).map((a) => a.studentId)
  );

  const absentees = schedule.labParticipants
    .map((p) => p.studentId)
    .filter((sid) => !submittedStudentIds.has(sid) && !existingAttendanceIds.has(sid));

  if (absentees.length > 0) {
    await prisma.attendance.createMany({
      data: absentees.map((studentId) => ({
        labScheduleId: scheduleId,
        studentId,
        status: AttendanceStatus.ABSENT,
        reason: "Did not submit laboratory feedback before deadline",
        markedAt: new Date(),
      })),
      skipDuplicates: true,
    });
  }
}

export const labScheduler = {
  start() {
    if (schedulerInterval) return;
    void this.tick();
    schedulerInterval = setInterval(() => {
      void this.tick();
    }, 30_000);
    schedulerInterval.unref?.();
  },

  stop() {
    if (schedulerInterval) {
      clearInterval(schedulerInterval);
      schedulerInterval = null;
    }
  },

  async tick() {
    const lockToken = await acquireSchedulerLock("lab:scheduler:lock", 45);
    if (!lockToken) return; // another instance owns this tick
    try {
      const now = new Date();
      const activeSchedules = await prisma.labSchedule.findMany({
        where: {
          isSuperseded: false,
          status: {
            in: [
              LabSessionStatus.SCHEDULED,
              LabSessionStatus.ACTIVE,
              LabSessionStatus.ONGOING,
              LabSessionStatus.PAUSED,
              LabSessionStatus.FEEDBACK_OPEN,
            ],
          },
        },
        include: {
          recurrence: { select: { autoStart: true, autoClose: true } },
          _count: {
            select: {
              submissions: true,
              attendance: true,
            },
          },
        },
      });

      for (const s of activeSchedules) {
        // Double-check safety: never touch ended/completed/cancelled/rescheduled/superseded occurrences
        if (isSessionEndedStatus(s.status) || s.endedAt || s.status === LabSessionStatus.CANCELLED || s.status === LabSessionStatus.RESCHEDULED || s.isSuperseded) {
          continue;
        }
        const autoStart = s.recurrence ? s.recurrence.autoStart !== false : true;
        const autoClose = s.recurrence ? s.recurrence.autoClose !== false : true;
        const opensAt = s.feedbackOpensAt || new Date(s.scheduledEndAt.getTime() - 5 * 60 * 1000);
        const closesAt = s.feedbackClosesAt || new Date(s.scheduledEndAt.getTime() + 15 * 60 * 1000);

        if (now >= closesAt && autoClose) {
          // Distinguish automatic closure from actual laboratory delivery!
          const [checkedInCount, feedbackCount] = await Promise.all([
            prisma.labParticipant.count({ where: { labScheduleId: s.id, checkInAt: { not: null } } }),
            prisma.feedbackResponse.count({ where: { labScheduleId: s.id } }),
          ]);
          const hasActivity =
            s.deliveryVerified ||
            s._count.submissions > 0 ||
            s._count.attendance > 0 ||
            checkedInCount > 0 ||
            feedbackCount > 0;

          const nextStatus = hasActivity ? LabSessionStatus.COMPLETED : LabSessionStatus.ENDED;
          await prisma.labSchedule.update({
            where: { id: s.id },
            data: {
              status: nextStatus,
              isActive: false,
              isCompleted: hasActivity,
              endedAt: now,
              autoClosedAt: now,
            },
          });
          await prisma.feedbackForm.updateMany({
            where: { labScheduleId: s.id },
            data: { isActive: false },
          }).catch(() => undefined);
          if (hasActivity) {
            await finalizeAbsencesForSchedule(s.id);
          }
          await emitLabSessionUpdated(s.id, "ENDED").catch(() => undefined);
        } else if (
          s.status !== LabSessionStatus.PAUSED &&
          now >= opensAt &&
          now < closesAt &&
          s.status !== LabSessionStatus.FEEDBACK_OPEN
        ) {
          await prisma.labSchedule.update({
            where: { id: s.id },
            data: { status: LabSessionStatus.FEEDBACK_OPEN, isActive: true },
          });
          await notifyEligibleStudentsFeedbackOpen(s.id);
          await emitLabSessionUpdated(s.id, "UPDATED").catch(() => undefined);
        } else if (
          autoStart &&
          now >= s.scheduledStartAt &&
          now < opensAt &&
          s.status === LabSessionStatus.SCHEDULED
        ) {
          await prisma.labSchedule.update({
            where: { id: s.id },
            data: { status: LabSessionStatus.ACTIVE, isActive: true, startedAt: s.startedAt || now },
          });
          await emitLabSessionUpdated(s.id, "STARTED").catch(() => undefined);
        }
      }
    } catch (err) {
      logger.error("[LabScheduler] Tick error", {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      await releaseSchedulerLock("lab:scheduler:lock", lockToken);
    }
  },
};

export async function getPendingStudentFeedback(userId: string) {
  const student = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!student) return [];

  const openParticipations = await prisma.labParticipant.findMany({
    where: {
      studentId: student.id,
      labSchedule: {
        status: LabSessionStatus.FEEDBACK_OPEN,
      },
    },
    include: {
      labSchedule: {
        include: {
          subject: { select: { code: true, name: true } },
          faculty: { include: { user: { select: { fullName: true } } } },
          feedbackForms: { where: { isActive: true }, take: 1 },
        },
      },
    },
  });

  const pending: any[] = [];
  for (const p of openParticipations) {
    const form = p.labSchedule.feedbackForms[0];
    if (!form) continue;
    const existing = await prisma.feedbackResponse.findFirst({
      where: { feedbackFormId: form.id, studentId: student.id },
      select: { id: true },
    });
    if (!existing) {
      pending.push({
        labScheduleId: p.labSchedule.id,
        feedbackFormId: form.id,
        title: p.labSchedule.title,
        subjectCode: p.labSchedule.subject.code,
        subjectName: p.labSchedule.subject.name,
        facultyName: p.labSchedule.faculty.user.fullName,
        feedbackClosesAt: p.labSchedule.feedbackClosesAt || p.labSchedule.scheduledEndAt,
        checkedIn: Boolean(p.checkInAt),
      });
    }
  }
  return pending;
}

export async function checkInStudentToLab(userId: string, labScheduleId: string) {
  const student = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!student) throw new ApiError("Student profile not found", 404);

  const participant = await prisma.labParticipant.findUnique({
    where: { labScheduleId_studentId: { labScheduleId, studentId: student.id } },
  });
  if (!participant) throw new ApiError("Not enrolled in this laboratory session", 403);

  const now = new Date();
  await prisma.labParticipant.update({
    where: { id: participant.id },
    data: { checkInAt: participant.checkInAt || now, lastActivityAt: now },
  });
  return { checkedIn: true, checkInAt: participant.checkInAt || now };
}

export async function submitStudentLabFeedback(
  userId: string,
  payload: {
    labScheduleId: string;
    feedbackFormId: string;
    facultyExplanation: number;
    conceptUnderstanding: number;
    difficulty: number;
    compilerExperience: number;
    labInfrastructure: number;
    taskCompletion: "COMPLETED" | "PARTIAL" | "INCOMPLETE";
    technicalIssues?: string;
    comments?: string;
  }
) {
  const student = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!student) throw new ApiError("Student profile not found", 404);

  const ratings = [
    payload.facultyExplanation,
    payload.conceptUnderstanding,
    payload.difficulty,
    payload.compilerExperience,
    payload.labInfrastructure,
  ];
  if (ratings.some((r) => typeof r !== "number" || r < 1 || r > 5)) {
    throw new ApiError("All ratings must be between 1 and 5", 400);
  }

  return prisma.$transaction(async (tx) => {
    const schedule = await tx.labSchedule.findUnique({
      where: { id: payload.labScheduleId },
      include: { subject: { select: { name: true, code: true } } },
    });
    if (!schedule) throw new ApiError("Laboratory schedule not found", 404);

    if (
      schedule.status !== LabSessionStatus.FEEDBACK_OPEN &&
      schedule.status !== LabSessionStatus.ONGOING &&
      schedule.status !== LabSessionStatus.ACTIVE
    ) {
      throw new ApiError("Feedback window is closed for this laboratory session", 409);
    }

    const participant = await tx.labParticipant.findUnique({
      where: { labScheduleId_studentId: { labScheduleId: schedule.id, studentId: student.id } },
    });
    if (!participant) {
      throw new ApiError("You are not assigned to this laboratory session", 403);
    }

    const existing = await tx.feedbackResponse.findFirst({
      where: { feedbackFormId: payload.feedbackFormId, studentId: student.id },
      select: { id: true },
    });
    if (existing) {
      throw new ApiError("Feedback already submitted for this laboratory session", 409);
    }

    const now = new Date();
    const response = await tx.feedbackResponse.create({
      data: {
        feedbackFormId: payload.feedbackFormId,
        labScheduleId: schedule.id,
        studentId: student.id,
        ratings: {
          facultyExplanation: payload.facultyExplanation,
          conceptUnderstanding: payload.conceptUnderstanding,
          difficulty: payload.difficulty,
          compilerExperience: payload.compilerExperience,
          labInfrastructure: payload.labInfrastructure,
        },
        taskCompletion: payload.taskCompletion || "COMPLETED",
        technicalIssues: payload.technicalIssues?.trim() || null,
        comments: payload.comments?.trim() || null,
        submittedAt: now,
      },
    });

    let attendanceMarked = false;
    // Requirement 3: Never mark a student PRESENT solely because feedback was submitted.
    // Authorized check-in (participant.checkInAt) or explicit faculty confirmation is required.
    if (participant.checkInAt) {
      await tx.attendance.upsert({
        where: { labScheduleId_studentId: { labScheduleId: schedule.id, studentId: student.id } },
        create: {
          labScheduleId: schedule.id,
          studentId: student.id,
          status: AttendanceStatus.PRESENT,
          checkInAt: participant.checkInAt,
          markedAt: now,
          reason: "Verified via authorized session check-in and feedback",
        },
        update: {
          status: AttendanceStatus.PRESENT,
          markedAt: now,
        },
      });
      attendanceMarked = true;
    }

    await tx.notification.create({
      data: {
        userId,
        type: "INFO",
        title: `Feedback & Attendance Recorded`,
        content: attendanceMarked
          ? `Your feedback for ${schedule.subject.code} was saved and attendance marked PRESENT.`
          : `Your feedback for ${schedule.subject.code} was saved.`,
        link: "/student/attendance",
      },
    });

    return { response, attendanceMarked, submittedAt: now };
  });
}

export async function correctAttendanceRecord(
  actorUserId: string,
  attendanceId: string,
  status: AttendanceStatus,
  reason: string
) {
  const trimmed = reason?.trim();
  if (!trimmed || trimmed.length < 3) {
    throw new ApiError("A valid correction reason is required", 400);
  }
  const existing = await prisma.attendance.findUnique({ where: { id: attendanceId } });
  if (!existing) throw new ApiError("Attendance record not found", 404);

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.attendance.update({
      where: { id: attendanceId },
      data: {
        status,
        isCorrected: true,
        correctionReason: trimmed,
        correctedAt: new Date(),
        markedBy: actorUserId,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: actorUserId,
        action: "ATTENDANCE_CORRECTED",
        resource: "Attendance",
        resourceId: attendanceId,
        details: { previousStatus: existing.status, newStatus: status, reason: trimmed },
      },
    });
    return row;
  });
  return updated;
}

function summarizeFeedbackSchedules(
  schedules: Array<{
    id: string;
    title: string;
    scheduledStartAt: Date;
    scheduledEndAt: Date;
    status: LabSessionStatus;
    groupName: string | null;
    subject: { code: string; name: string };
    section: { id: string; name: string; code: string };
    faculty: { id: string; user: { fullName: string } };
    labParticipants: Array<{ id: string }>;
    attendance: Array<{ status: AttendanceStatus }>;
    feedbackForms: Array<{
      responses: Array<{
        id: string;
        ratings: Prisma.JsonValue;
        taskCompletion: string | null;
        technicalIssues: string | null;
        comments: string | null;
        submittedAt: Date;
        student: { registrationNumber: string | null; user: { fullName: string } };
      }>;
    }>;
  }>
) {
  let totalEligible = 0;
  let feedbackSubmitted = 0;
  let presentCount = 0;
  let absentCount = 0;
  let sumFaculty = 0;
  let sumCompiler = 0;
  let sumLab = 0;
  let ratingCount = 0;
  let completedTasks = 0;
  const difficultyDistribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const technicalIssues: Array<{ scheduleTitle: string; issue: string; submittedAt: Date }> = [];
  const rows: any[] = [];

  for (const s of schedules) {
    // Protect faculty & students: exclude cancelled and superseded rescheduled sessions from metrics!
    const isExcluded =
      String((s as any).status || "").toUpperCase() === "CANCELLED" ||
      String((s as any).status || "").toUpperCase() === "RESCHEDULED" ||
      Boolean((s as any).isSuperseded);
    if (!isExcluded) {
      const eligible = s.labParticipants.length;
      totalEligible += eligible;
      const pres = s.attendance.filter((a) => a.status === AttendanceStatus.PRESENT).length;
      const abs = s.attendance.filter((a) => a.status === AttendanceStatus.ABSENT).length;
      presentCount += pres;
      absentCount += abs;
    }

    const responses = s.feedbackForms.flatMap((f) => f.responses);
    feedbackSubmitted += responses.length;

    for (const r of responses) {
      const rat = (r.ratings || {}) as any;
      const fRat = Number(rat.facultyExplanation || 0);
      const cRat = Number(rat.compilerExperience || 0);
      const lRat = Number(rat.labInfrastructure || 0);
      const diff = Math.round(Number(rat.difficulty || 0));
      if (fRat > 0) {
        sumFaculty += fRat;
        sumCompiler += cRat || fRat;
        sumLab += lRat || fRat;
        ratingCount += 1;
      }
      if (diff >= 1 && diff <= 5) {
        difficultyDistribution[diff] = (difficultyDistribution[diff] || 0) + 1;
      }
      if (r.taskCompletion === "COMPLETED") completedTasks += 1;
      if (r.technicalIssues) {
        technicalIssues.push({
          scheduleTitle: s.title,
          issue: r.technicalIssues,
          submittedAt: r.submittedAt,
        });
      }
      rows.push({
        id: r.id,
        scheduleId: s.id,
        scheduleTitle: s.title,
        subjectCode: s.subject.code,
        subjectName: s.subject.name,
        sectionName: s.section.name,
        groupName: s.groupName || "All",
        facultyName: s.faculty.user.fullName,
        studentName: r.student.user.fullName,
        registrationNumber: r.student.registrationNumber,
        ratings: rat,
        taskCompletion: r.taskCompletion || "COMPLETED",
        technicalIssues: r.technicalIssues,
        comments: r.comments,
        submittedAt: r.submittedAt,
      });
    }
  }

  const fairMetrics = computeFairSessionMetrics(schedules as any);
  return {
    summary: {
      totalSchedules: schedules.length,
      totalEligible,
      feedbackSubmitted,
      feedbackPending: Math.max(0, totalEligible - feedbackSubmitted),
      presentStudents: presentCount,
      absentStudents: absentCount,
      attendancePct: totalEligible > 0 ? Math.round((presentCount / totalEligible) * 100) : 0,
      avgFacultyRating: ratingCount > 0 ? Number((sumFaculty / ratingCount).toFixed(2)) : 0,
      avgCompilerRating: ratingCount > 0 ? Number((sumCompiler / ratingCount).toFixed(2)) : 0,
      avgLabRating: ratingCount > 0 ? Number((sumLab / ratingCount).toFixed(2)) : 0,
      taskCompletionPct: feedbackSubmitted > 0 ? Math.round((completedTasks / feedbackSubmitted) * 100) : 0,
      difficultyDistribution,
      eligibleSessions: fairMetrics.eligibleSessions,
      completedSessions: fairMetrics.completedSessions,
      missedSessions: fairMetrics.missedSessions,
      cancelledSessions: fairMetrics.cancelledSessions,
      rescheduledSessions: fairMetrics.rescheduledSessions,
      completionRatePct: fairMetrics.completionRatePct,
      completionRateLabel: fairMetrics.completionRateLabel,
    },
    technicalIssues,
    responses: rows,
    schedules: schedules.map((s) => ({
      id: s.id,
      title: s.title,
      subjectCode: s.subject.code,
      subjectName: s.subject.name,
      sectionName: s.section.name,
      groupName: s.groupName || "All",
      facultyName: s.faculty.user.fullName,
      status: s.status,
      scheduledStartAt: s.scheduledStartAt,
      scheduledEndAt: s.scheduledEndAt,
      eligible: s.labParticipants.length,
      submitted: s.feedbackForms.reduce((acc, f) => acc + f.responses.length, 0),
      present: s.attendance.filter((a) => a.status === AttendanceStatus.PRESENT).length,
      absent: s.attendance.filter((a) => a.status === AttendanceStatus.ABSENT).length,
    })),
  };
}

export async function getFacultyFeedbackDashboard(
  facultyUserId: string,
  filters?: { labScheduleId?: string; sectionId?: string; groupName?: string; date?: string }
) {
  const faculty = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    select: { id: true },
  });
  if (!faculty) {
    return summarizeFeedbackSchedules([]);
  }

  const where: any = { facultyId: faculty.id };
  if (filters?.labScheduleId) where.id = filters.labScheduleId;
  if (filters?.sectionId) where.sectionId = filters.sectionId;
  if (filters?.groupName) where.groupName = filters.groupName;
  if (filters?.date) {
    const start = new Date(`${filters.date}T00:00:00+05:30`);
    const end = new Date(`${filters.date}T23:59:59+05:30`);
    if (!Number.isNaN(start.getTime())) {
      where.scheduledStartAt = { gte: start, lte: end };
    }
  }

  const schedules = await prisma.labSchedule.findMany({
    where,
    include: {
      subject: { select: { code: true, name: true } },
      section: { select: { id: true, name: true, code: true } },
      faculty: { select: { id: true, user: { select: { fullName: true } } } },
      labParticipants: { select: { id: true } },
      attendance: { select: { status: true } },
      feedbackForms: {
        include: {
          responses: {
            include: {
              student: {
                select: {
                  registrationNumber: true,
                  user: { select: { fullName: true } },
                },
              },
            },
            orderBy: { submittedAt: "desc" },
          },
        },
      },
    },
    orderBy: { scheduledStartAt: "desc" },
  });

  return summarizeFeedbackSchedules(schedules);
}

export async function getHodFeedbackDashboard(filters?: {
  facultyId?: string;
  sectionId?: string;
  subjectId?: string;
  groupName?: string;
}) {
  const where: any = {};
  if (filters?.facultyId) where.facultyId = filters.facultyId;
  if (filters?.sectionId) where.sectionId = filters.sectionId;
  if (filters?.subjectId) where.subjectId = filters.subjectId;
  if (filters?.groupName) where.groupName = filters.groupName;

  const schedules = await prisma.labSchedule.findMany({
    where,
    include: {
      subject: { select: { code: true, name: true } },
      section: { select: { id: true, name: true, code: true } },
      faculty: { select: { id: true, user: { select: { fullName: true } } } },
      labParticipants: { select: { id: true } },
      attendance: { select: { status: true } },
      feedbackForms: {
        include: {
          responses: {
            include: {
              student: {
                select: {
                  registrationNumber: true,
                  user: { select: { fullName: true } },
                },
              },
            },
            orderBy: { submittedAt: "desc" },
          },
        },
      },
    },
    orderBy: { scheduledStartAt: "desc" },
    take: 200,
  });

  const base = summarizeFeedbackSchedules(schedules);

  // Breakdown aggregations for HOD charts
  const facultyWise = new Map<string, { name: string; count: number; ratingSum: number; eligible: number; present: number }>();
  const sectionWise = new Map<string, { name: string; count: number; eligible: number; present: number }>();
  for (const s of base.schedules) {
    const fKey = s.facultyName;
    const fEntry = facultyWise.get(fKey) || { name: fKey, count: 0, ratingSum: 0, eligible: 0, present: 0 };
    fEntry.eligible += s.eligible;
    fEntry.present += s.present;
    facultyWise.set(fKey, fEntry);

    const secKey = s.sectionName;
    const secEntry = sectionWise.get(secKey) || { name: secKey, count: 0, eligible: 0, present: 0 };
    secEntry.eligible += s.eligible;
    secEntry.present += s.present;
    sectionWise.set(secKey, secEntry);
  }
  for (const r of base.responses) {
    const fEntry = facultyWise.get(r.facultyName);
    if (fEntry) {
      fEntry.count += 1;
      fEntry.ratingSum += Number(r.ratings?.facultyExplanation || 0);
    }
    const secEntry = sectionWise.get(r.sectionName);
    if (secEntry) {
      secEntry.count += 1;
    }
  }

  return {
    ...base,
    facultyBreakdown: Array.from(facultyWise.values()).map((f) => ({
      facultyName: f.name,
      responses: f.count,
      avgRating: f.count > 0 ? Number((f.ratingSum / f.count).toFixed(2)) : 0,
      attendancePct: f.eligible > 0 ? Math.round((f.present / f.eligible) * 100) : 0,
    })),
    sectionBreakdown: Array.from(sectionWise.values()).map((sec) => ({
      sectionName: sec.name,
      responses: sec.count,
      attendancePct: sec.eligible > 0 ? Math.round((sec.present / sec.eligible) * 100) : 0,
    })),
  };
}

export async function generateFeedbackExportBuffer(params: {
  role: "FACULTY" | "ADMIN" | "SUPER_ADMIN";
  userId: string;
  format: "pdf" | "csv" | "xlsx";
}) {
  const data =
    params.role === "FACULTY"
      ? await getFacultyFeedbackDashboard(params.userId)
      : await getHodFeedbackDashboard();

  const generatedAt = formatIstTimestamp(new Date());

  if (params.format === "csv" || params.format === "xlsx") {
    const header = [
      "Schedule",
      "Subject",
      "Section",
      "Group",
      "Faculty",
      "RegNo",
      "Student",
      "FacultyRating",
      "ConceptRating",
      "Difficulty",
      "CompilerRating",
      "LabRating",
      "TaskCompletion",
      "TechnicalIssues",
      "Comments",
      "SubmittedAtIST",
    ];
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      header.join(","),
      ...data.responses.map((r) =>
        [
          r.scheduleTitle,
          `${r.subjectCode} ${r.subjectName}`,
          r.sectionName,
          r.groupName,
          r.facultyName,
          r.registrationNumber || "",
          r.studentName,
          r.ratings?.facultyExplanation ?? "",
          r.ratings?.conceptUnderstanding ?? "",
          r.ratings?.difficulty ?? "",
          r.ratings?.compilerExperience ?? "",
          r.ratings?.labInfrastructure ?? "",
          r.taskCompletion,
          r.technicalIssues || "",
          r.comments || "",
          formatIstTimestamp(new Date(r.submittedAt)),
        ]
          .map(escape)
          .join(",")
      ),
    ];
    return {
      contentType: params.format === "xlsx" ? "application/vnd.ms-excel" : "text/csv; charset=utf-8",
      filename: `rgmcse-feedback-report.${params.format === "xlsx" ? "xls" : "csv"}`,
      buffer: Buffer.from(lines.join("\n"), "utf8"),
    };
  }

  // Branded PDF via PDFKit with page numbers and timestamps
  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: "A4", bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(15).font("Helvetica-Bold").text("RGMCET — Department of Computer Science & Engineering");
    doc.fontSize(11).font("Helvetica").text("RGMCSE Compiler — Laboratory Feedback & Attendance Report");
    doc.fontSize(9).fillColor("#555555").text(`Generated: ${generatedAt} IST`);
    doc.moveDown(0.8);
    doc.fillColor("#000000").fontSize(10).font("Helvetica-Bold").text("Summary Metrics");
    doc.font("Helvetica").fontSize(9).text(
      `Schedules: ${data.summary.totalSchedules} | Eligible: ${data.summary.totalEligible} | Submitted: ${data.summary.feedbackSubmitted} | Present: ${data.summary.presentStudents} (${data.summary.attendancePct}%)`
    );
    doc.text(
      `Avg Faculty Rating: ${data.summary.avgFacultyRating}/5 | Avg Compiler Rating: ${data.summary.avgCompilerRating}/5 | Avg Lab Rating: ${data.summary.avgLabRating}/5 | Task Completion: ${data.summary.taskCompletionPct}%`
    );
    doc.moveDown(0.8);

    doc.font("Helvetica-Bold").fontSize(10).text("Submitted Responses");
    doc.moveDown(0.3);
    doc.font("Helvetica").fontSize(8);
    for (const r of data.responses.slice(0, 100)) {
      doc.text(
        `• [${r.subjectCode} / ${r.sectionName}] ${r.registrationNumber || r.studentName} — Fac: ${r.ratings?.facultyExplanation ?? "-"}/5, Comp: ${r.ratings?.compilerExperience ?? "-"}/5, Task: ${r.taskCompletion}${r.comments ? ` — "${r.comments.slice(0, 80)}"` : ""}`
      );
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc
        .fontSize(8)
        .fillColor("#666666")
        .text(
          `RGMCET CSE Academic Report | Page ${i + 1} of ${range.count}`,
          40,
          doc.page.height - 30,
          { align: "center" }
        );
    }
    doc.end();
  });

  return {
    contentType: "application/pdf",
    filename: "rgmcse-feedback-report.pdf",
    buffer,
  };
}

export async function createRecurringLabSchedule(
  actorUserId: string,
  actorRole: string,
  payload: {
    title: string;
    description?: string;
    academicYearId: string;
    semesterId: string;
    subjectId: string;
    sectionId: string;
    facultyId?: string;
    groupName?: string;
    weekday: number;
    startTime: string;
    endTime: string;
    semesterStartDate: string;
    semesterEndDate: string;
    holidayDates?: string[];
    attendancePolicy?: string;
    autoGenerate?: boolean;
    autoStart?: boolean;
    autoClose?: boolean;
    excludeHolidays?: boolean;
  }
) {
  if (!payload.title?.trim()) throw new ApiError("Laboratory title is required", 400);
  const startDt = new Date(`${payload.semesterStartDate}T00:00:00+05:30`);
  const endDt = new Date(`${payload.semesterEndDate}T23:59:59+05:30`);
  if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt <= startDt) {
    throw new ApiError("Valid semester start and end dates are required", 400);
  }

  let resolvedFacultyId = payload.facultyId;
  if (String(actorRole).toUpperCase() === "FACULTY") {
    const fp = await prisma.facultyProfile.findUnique({ where: { userId: actorUserId } });
    if (!fp) throw new ApiError("Faculty profile not found", 403);
    resolvedFacultyId = fp.id;
  }
  if (!resolvedFacultyId) throw new ApiError("Assigned faculty is required", 400);

  const autoGenerate = payload.autoGenerate !== false;
  const autoStart = payload.autoStart !== false;
  const autoClose = payload.autoClose !== false;
  const excludeHolidays = payload.excludeHolidays !== false;

  const holidaySet = new Set((payload.holidayDates || []).map((d) => d.trim()).filter(Boolean));
  const [activeHolidays, semRow] = await Promise.all([
    excludeHolidays
      ? prisma.academicHoliday.findMany({
          where: { isActive: true, startDate: { lte: endDt }, endDate: { gte: startDt } },
        })
      : Promise.resolve([]),
    prisma.semester.findUnique({ where: { id: payload.semesterId }, select: { name: true } }),
  ]);
  const semYearMatch = semRow?.name?.match(/^([1-4])-[12]\b/);
  const semYear = semYearMatch ? Number(semYearMatch[1]) : null;

  const recurrence = await prisma.recurringLabSchedule.create({
    data: {
      title: payload.title.trim(),
      description: payload.description?.trim() || null,
      subjectId: payload.subjectId,
      sectionId: payload.sectionId,
      facultyId: resolvedFacultyId,
      academicYearId: payload.academicYearId,
      semesterId: payload.semesterId,
      groupName: payload.groupName?.trim() || null,
      weekday: Number(payload.weekday),
      startTime: payload.startTime,
      endTime: payload.endTime,
      timezone: "Asia/Kolkata",
      semesterStartDate: startDt,
      semesterEndDate: endDt,
      holidayDates: Array.from(holidaySet),
      attendancePolicy: payload.attendancePolicy || "CHECKIN_AND_CONFIRM",
      autoGenerate,
      autoStart,
      autoClose,
      excludeHolidays,
      createdById: actorUserId,
    },
  });

  if (!autoGenerate) {
    return { recurrence, generatedCount: 0, skippedHolidayCount: 0, sessions: [] };
  }

  const eligibleStudents = await resolveEligibleStudentProfiles(payload.sectionId, payload.groupName, payload.subjectId);
  const createdSessions: any[] = [];
  let skippedHolidayCount = 0;
  const cursor = new Date(startDt);
  const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  while (
    cursor <= endDt &&
    weekdayNames.indexOf(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "short" }).format(cursor)) !==
      Number(payload.weekday)
  ) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  let weekNumber = 1;
  while (cursor <= endDt && weekNumber <= 30) {
    const dateStr = cursor.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const times = resolveScheduleTimestamps({
      labDate: dateStr,
      startTime: payload.startTime,
      endTime: payload.endTime,
    });
    const matchedHoliday = excludeHolidays
      ? activeHolidays.find((h) => {
          if (h.scope === "YEAR" && h.targetYear && semYear && h.targetYear !== semYear) return false;
          return times.start >= h.startDate && times.start <= h.endDate;
        })
      : null;

    if (holidaySet.has(dateStr) || matchedHoliday) {
      // Persist skipped holiday occurrence so Week numbering stays intact (Week 3 stays Week 3!)
      const occurrenceKey = buildOccurrenceKey(recurrence.id, weekNumber, dateStr);
      await prisma.labSchedule
        .create({
          data: {
            recurrenceId: recurrence.id,
            weekNumber,
            occurrenceKey,
            title: `${payload.title.trim()} — Week ${weekNumber}`,
            description: payload.description?.trim() || null,
            subjectId: payload.subjectId,
            sectionId: payload.sectionId,
            facultyId: resolvedFacultyId,
            academicYearId: payload.academicYearId,
            semesterId: payload.semesterId,
            scheduledStartAt: times.start,
            scheduledEndAt: times.end,
            feedbackOpensAt: times.feedbackOpensAt,
            feedbackClosesAt: times.feedbackClosesAt,
            durationMinutes: times.durationMinutes,
            timezone: "Asia/Kolkata",
            groupName: payload.groupName?.trim() || null,
            attendancePolicy: payload.attendancePolicy || "CHECKIN_AND_CONFIRM",
            feedbackRequired: false,
            status: LabSessionStatus.CANCELLED,
            isActive: false,
            isCompleted: false,
            cancellationReason: matchedHoliday ? "Public Holiday" : "College Holiday",
            cancellationRemarks: matchedHoliday?.title || "Excluded holiday exception",
            cancelledById: actorUserId,
            cancelledAt: new Date(),
            cancellationScope: "HOLIDAY",
            holidayId: matchedHoliday?.id || null,
          },
        })
        .catch(() => undefined);
      skippedHolidayCount += 1;
      weekNumber += 1;
      cursor.setUTCDate(cursor.getUTCDate() + 7);
      continue;
    }

    const conflicts = await checkLabScheduleConflicts({
      facultyId: resolvedFacultyId,
      sectionId: payload.sectionId,
      groupName: payload.groupName,
      start: times.start,
      end: times.end,
    });
    if (conflicts.length > 0 && createdSessions.length === 0) {
      await prisma.recurringLabSchedule.delete({ where: { id: recurrence.id } });
      throw new ApiError(`Schedule conflict detected with "${conflicts[0].title}" on ${dateStr}`, 409);
    }
    if (conflicts.length === 0) {
      const now = new Date();
      let initialStatus: LabSessionStatus = LabSessionStatus.SCHEDULED;
      if (now >= times.feedbackClosesAt) initialStatus = LabSessionStatus.MISSED;
      else if (now >= times.feedbackOpensAt) initialStatus = LabSessionStatus.FEEDBACK_OPEN;
      else if (now >= times.start) initialStatus = LabSessionStatus.ONGOING;

      try {
        const occurrenceKey = buildOccurrenceKey(recurrence.id, weekNumber, dateStr);
        const session = await prisma.labSchedule.create({
          data: {
            recurrenceId: recurrence.id,
            weekNumber,
            occurrenceKey,
            title: `${payload.title.trim()} — Week ${weekNumber}`,
            description: payload.description?.trim() || null,
            subjectId: payload.subjectId,
            sectionId: payload.sectionId,
            facultyId: resolvedFacultyId,
            academicYearId: payload.academicYearId,
            semesterId: payload.semesterId,
            scheduledStartAt: times.start,
            scheduledEndAt: times.end,
            feedbackOpensAt: times.feedbackOpensAt,
            feedbackClosesAt: times.feedbackClosesAt,
            durationMinutes: times.durationMinutes,
            timezone: "Asia/Kolkata",
            groupName: payload.groupName?.trim() || null,
            attendancePolicy: payload.attendancePolicy || "CHECKIN_AND_CONFIRM",
            feedbackRequired: true,
            status: initialStatus,
            isActive: initialStatus === LabSessionStatus.ONGOING || initialStatus === LabSessionStatus.FEEDBACK_OPEN,
            isCompleted: false,
          },
        });
        await prisma.feedbackForm.create({
          data: {
            labScheduleId: session.id,
            title: `${session.title} — Laboratory Feedback`,
            description: "Automatic end-of-lab student feedback.",
            isMandatory: true,
            isAnonymous: false,
            isActive: true,
          },
        });
        if (eligibleStudents.length > 0) {
          await prisma.labParticipant.createMany({
            data: eligibleStudents.map((s) => ({
              labScheduleId: session.id,
              studentId: s.id,
              registrationNumber: s.registrationNumber || s.id.slice(0, 12),
              status: initialStatus,
            })),
            skipDuplicates: true,
          });
        }
        createdSessions.push(session);
      } catch {
        // Idempotent skip on unique (recurrenceId, weekNumber) / occurrenceKey
      }
    }
    weekNumber += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }

  return { recurrence, generatedCount: createdSessions.length, skippedHolidayCount, sessions: createdSessions };
}

export async function listRecurringLabSchedules(actor?: { id: string; role: string }) {
  const isFaculty = String(actor?.role || "").toUpperCase() === "FACULTY";
  const fp = isFaculty ? await prisma.facultyProfile.findUnique({ where: { userId: actor!.id } }) : null;
  return prisma.recurringLabSchedule.findMany({
    where: fp ? { facultyId: fp.id } : undefined,
    include: {
      subject: { select: { id: true, code: true, name: true } },
      section: { select: { id: true, code: true, name: true } },
      faculty: { include: { user: { select: { fullName: true } } } },
      _count: { select: { sessions: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function manageRecurringLabSchedule(
  recurrenceId: string,
  _actorUserId: string,
  action: "PAUSE" | "RESUME" | "END" | "ADD_HOLIDAY" | "EDIT_FUTURE",
  payload?: { holidayDate?: string; startTime?: string; endTime?: string; title?: string }
) {
  const rec = await prisma.recurringLabSchedule.findUnique({ where: { id: recurrenceId } });
  if (!rec) throw new ApiError("Recurring schedule not found", 404);
  const now = new Date();

  if (action === "PAUSE") {
    return prisma.recurringLabSchedule.update({ where: { id: recurrenceId }, data: { isPaused: true } });
  }
  if (action === "RESUME") {
    return prisma.recurringLabSchedule.update({ where: { id: recurrenceId }, data: { isPaused: false } });
  }
  if (action === "END") {
    const activeToEnd = await prisma.labSchedule.findMany({
      where: {
        recurrenceId,
        status: {
          in: [
            LabSessionStatus.ACTIVE,
            LabSessionStatus.ONGOING,
            LabSessionStatus.PAUSED,
            LabSessionStatus.FEEDBACK_OPEN,
          ],
        },
      },
      select: { id: true },
    });
    if (activeToEnd.length > 0) {
      const endIds = activeToEnd.map((r) => r.id);
      await prisma.labSchedule.updateMany({
        where: { id: { in: endIds } },
        data: { status: LabSessionStatus.ENDED, isActive: false, endedAt: now },
      });
      await prisma.feedbackForm.updateMany({
        where: { labScheduleId: { in: endIds } },
        data: { isActive: false },
      }).catch(() => undefined);
      for (const id of endIds) {
        await emitLabSessionUpdated(id, "ENDED").catch(() => undefined);
      }
    }
    await prisma.labSchedule.updateMany({
      where: { recurrenceId, status: LabSessionStatus.SCHEDULED, scheduledStartAt: { gt: now } },
      data: { status: LabSessionStatus.CANCELLED, isActive: false },
    });
    return prisma.recurringLabSchedule.update({ where: { id: recurrenceId }, data: { isEnded: true, autoGenerate: false } });
  }
  if (action === "ADD_HOLIDAY" && payload?.holidayDate) {
    const nextHolidays = Array.from(new Set([...rec.holidayDates, payload.holidayDate.trim()]));
    const dayStart = new Date(`${payload.holidayDate.trim()}T00:00:00+05:30`);
    const dayEnd = new Date(`${payload.holidayDate.trim()}T23:59:59+05:30`);
    await prisma.labSchedule.updateMany({
      where: { recurrenceId, scheduledStartAt: { gte: dayStart, lte: dayEnd }, status: LabSessionStatus.SCHEDULED },
      data: { status: LabSessionStatus.CANCELLED, isActive: false },
    });
    return prisma.recurringLabSchedule.update({ where: { id: recurrenceId }, data: { holidayDates: nextHolidays } });
  }
  if (action === "EDIT_FUTURE") {
    const future = await prisma.labSchedule.findMany({
      where: { recurrenceId, status: LabSessionStatus.SCHEDULED, scheduledStartAt: { gt: now } },
    });
    for (const s of future) {
      const dateStr = s.scheduledStartAt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      const times = resolveScheduleTimestamps({
        labDate: dateStr,
        startTime: payload?.startTime || rec.startTime,
        endTime: payload?.endTime || rec.endTime,
      });
      await prisma.labSchedule.update({
        where: { id: s.id },
        data: {
          title: payload?.title ? `${payload.title} — Week ${s.weekNumber || ""}`.trim() : s.title,
          scheduledStartAt: times.start,
          scheduledEndAt: times.end,
          feedbackOpensAt: times.feedbackOpensAt,
          feedbackClosesAt: times.feedbackClosesAt,
          durationMinutes: times.durationMinutes,
        },
      });
    }
    return prisma.recurringLabSchedule.update({
      where: { id: recurrenceId },
      data: {
        startTime: payload?.startTime || rec.startTime,
        endTime: payload?.endTime || rec.endTime,
        title: payload?.title || rec.title,
      },
    });
  }
  return rec;
}

export async function editLabSession(
  scheduleId: string,
  actorUserId: string,
  payload: { title?: string; labDate?: string; startTime?: string; endTime?: string; status?: LabSessionStatus }
) {
  const existing = await prisma.labSchedule.findUnique({ where: { id: scheduleId } });
  if (!existing) throw new ApiError("Lab session not found", 404);
  if (existing.status === LabSessionStatus.COMPLETED) {
    throw new ApiError("Historical completed sessions cannot be modified", 400);
  }
  const dateStr = payload.labDate || existing.scheduledStartAt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const startStr =
    payload.startTime ||
    existing.scheduledStartAt.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
  const endStr =
    payload.endTime ||
    existing.scheduledEndAt.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
  const times = resolveScheduleTimestamps({ labDate: dateStr, startTime: startStr, endTime: endStr });
  const updated = await prisma.labSchedule.update({
    where: { id: scheduleId },
    data: {
      title: payload.title?.trim() || existing.title,
      scheduledStartAt: times.start,
      scheduledEndAt: times.end,
      feedbackOpensAt: times.feedbackOpensAt,
      feedbackClosesAt: times.feedbackClosesAt,
      durationMinutes: times.durationMinutes,
      status: payload.status || existing.status,
    },
  });
  await prisma.auditLog.create({
    data: { actorId: actorUserId, action: "LAB_SESSION_EDITED", resource: "LabSchedule", resourceId: scheduleId, details: payload },
  });
  return updated;
}

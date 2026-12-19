import { AttendanceStatus, LabSessionStatus, Prisma } from "@prisma/client";
import PDFDocument from "pdfkit";
import type { Server as IOServer } from "socket.io";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { logger } from "../lib/logger";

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

export async function getHodLabScheduleOptions() {
  const [academicYears, departments, semesters, subjects, sections, faculty] = await Promise.all([
    prisma.academicYear.findMany({ orderBy: { startDate: "desc" } }),
    prisma.department.findMany({ where: { isActive: true }, orderBy: { code: "asc" } }),
    prisma.semester.findMany({ orderBy: { startDate: "desc" } }),
    prisma.subject.findMany({ where: { isActive: true }, orderBy: { code: "asc" } }),
    prisma.section.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    prisma.facultyProfile.findMany({
      where: { isActive: true },
      include: { user: { select: { id: true, fullName: true, email: true } } },
      orderBy: { employeeId: "asc" },
    }),
  ]);

  return { academicYears, departments, semesters, subjects, sections, faculty };
}

export async function listHodLabSchedules(filters?: { status?: string; sectionId?: string }) {
  const where: any = {};
  if (filters?.status) where.status = filters.status;
  if (filters?.sectionId) where.sectionId = filters.sectionId;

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

export async function createHodLabSchedule(
  actorUserId: string,
  payload: {
    title: string;
    description?: string;
    academicYearId: string;
    semesterId: string;
    subjectId: string;
    sectionId: string;
    facultyId: string;
    groupName?: string;
    scheduledStartAt?: string;
    scheduledEndAt?: string;
    labDate?: string;
    startTime?: string;
    endTime?: string;
    feedbackOpensAt?: string;
    feedbackClosesAt?: string;
    attendancePolicy?: string;
  }
) {
  if (!payload.title?.trim()) throw new ApiError("Laboratory title is required", 400);
  if (!payload.academicYearId || !payload.semesterId || !payload.subjectId || !payload.sectionId || !payload.facultyId) {
    throw new ApiError("Academic year, semester, subject, section, and faculty are required", 400);
  }

  const times = resolveScheduleTimestamps(payload);
  const now = new Date();
  let initialStatus: LabSessionStatus = LabSessionStatus.SCHEDULED;
  if (now >= times.feedbackClosesAt) {
    initialStatus = LabSessionStatus.COMPLETED;
  } else if (now >= times.feedbackOpensAt) {
    initialStatus = LabSessionStatus.FEEDBACK_OPEN;
  } else if (now >= times.start) {
    initialStatus = LabSessionStatus.ONGOING;
  }

  const created = await prisma.$transaction(async (tx) => {
    const schedule = await tx.labSchedule.create({
      data: {
        title: payload.title.trim(),
        description: payload.description?.trim() || null,
        subjectId: payload.subjectId,
        sectionId: payload.sectionId,
        facultyId: payload.facultyId,
        academicYearId: payload.academicYearId,
        semesterId: payload.semesterId,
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
        isActive: initialStatus === LabSessionStatus.ONGOING || initialStatus === LabSessionStatus.FEEDBACK_OPEN,
        isCompleted: initialStatus === LabSessionStatus.COMPLETED,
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

    // Enroll eligible students from the section (filtered by groupName/batch if provided)
    const studentWhere: any = { sectionId: payload.sectionId, isActive: true };
    if (payload.groupName?.trim() && payload.groupName.trim().toLowerCase() !== "all") {
      studentWhere.batch = payload.groupName.trim();
    }
    const eligibleStudents = await tx.studentProfile.findMany({
      where: studentWhere,
      select: { id: true, registrationNumber: true },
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
  });

  if (initialStatus === LabSessionStatus.FEEDBACK_OPEN) {
    await notifyEligibleStudentsFeedbackOpen(created.id).catch(() => undefined);
  }

  return created;
}

export async function updateLabScheduleStatus(
  scheduleId: string,
  actorUserId: string,
  status: LabSessionStatus
) {
  const existing = await prisma.labSchedule.findUnique({ where: { id: scheduleId } });
  if (!existing) throw new ApiError("Lab schedule not found", 404);

  const updated = await prisma.labSchedule.update({
    where: { id: scheduleId },
    data: {
      status,
      isActive: status === LabSessionStatus.ONGOING || status === LabSessionStatus.FEEDBACK_OPEN || status === LabSessionStatus.ACTIVE,
      isCompleted: status === LabSessionStatus.COMPLETED,
      endedAt: status === LabSessionStatus.COMPLETED ? new Date() : existing.endedAt,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId: actorUserId,
      action: "LAB_SCHEDULE_STATUS_UPDATED",
      resource: "LabSchedule",
      resourceId: scheduleId,
      details: { previous: existing.status, next: status },
    },
  });

  if (status === LabSessionStatus.FEEDBACK_OPEN) {
    await notifyEligibleStudentsFeedbackOpen(scheduleId).catch(() => undefined);
  } else if (status === LabSessionStatus.COMPLETED) {
    await finalizeAbsencesForSchedule(scheduleId).catch(() => undefined);
  }

  return updated;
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
  if (!schedule || schedule.attendancePolicy === "MANUAL") return;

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
    try {
      const now = new Date();
      const activeSchedules = await prisma.labSchedule.findMany({
        where: {
          status: {
            in: [
              LabSessionStatus.SCHEDULED,
              LabSessionStatus.ACTIVE,
              LabSessionStatus.ONGOING,
              LabSessionStatus.FEEDBACK_OPEN,
            ],
          },
        },
      });

      for (const s of activeSchedules) {
        const opensAt = s.feedbackOpensAt || new Date(s.scheduledEndAt.getTime() - 5 * 60 * 1000);
        const closesAt = s.feedbackClosesAt || new Date(s.scheduledEndAt.getTime() + 15 * 60 * 1000);

        if (now >= closesAt && s.status !== LabSessionStatus.COMPLETED) {
          await prisma.labSchedule.update({
            where: { id: s.id },
            data: { status: LabSessionStatus.COMPLETED, isActive: false, isCompleted: true, endedAt: now },
          });
          await finalizeAbsencesForSchedule(s.id);
        } else if (
          now >= opensAt &&
          now < closesAt &&
          s.status !== LabSessionStatus.FEEDBACK_OPEN
        ) {
          await prisma.labSchedule.update({
            where: { id: s.id },
            data: { status: LabSessionStatus.FEEDBACK_OPEN, isActive: true },
          });
          await notifyEligibleStudentsFeedbackOpen(s.id);
        } else if (
          now >= s.scheduledStartAt &&
          now < opensAt &&
          s.status === LabSessionStatus.SCHEDULED
        ) {
          await prisma.labSchedule.update({
            where: { id: s.id },
            data: { status: LabSessionStatus.ONGOING, isActive: true, startedAt: s.startedAt || now },
          });
        }
      }
    } catch (err) {
      logger.error("[LabScheduler] Tick error", {
        error: err instanceof Error ? err.message : String(err),
      });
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
    const policy = schedule.attendancePolicy || "FEEDBACK_MARKED";
    const qualifiesForAttendance =
      policy === "FEEDBACK_MARKED" ||
      (policy === "CHECKIN_AND_FEEDBACK" && Boolean(participant.checkInAt));

    if (qualifiesForAttendance) {
      await tx.attendance.upsert({
        where: { labScheduleId_studentId: { labScheduleId: schedule.id, studentId: student.id } },
        create: {
          labScheduleId: schedule.id,
          studentId: student.id,
          status: AttendanceStatus.PRESENT,
          checkInAt: participant.checkInAt || now,
          markedAt: now,
          reason: "Verified via in-window laboratory feedback submission",
        },
        update: {
          status: AttendanceStatus.PRESENT,
          markedAt: now,
          reason: "Verified via in-window laboratory feedback submission",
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
    const eligible = s.labParticipants.length;
    totalEligible += eligible;
    const pres = s.attendance.filter((a) => a.status === AttendanceStatus.PRESENT).length;
    const abs = s.attendance.filter((a) => a.status === AttendanceStatus.ABSENT).length;
    presentCount += pres;
    absentCount += abs;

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
  if (!faculty) throw new ApiError("Faculty profile not found", 404);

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

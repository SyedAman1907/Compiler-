import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { resolveFacultyMaster } from "./academicIntelligence.service";
import { formatFacultyName } from "../utils/formatters";
import PDFDocument from "pdfkit";

let ioRef: any = null;
export function setInternalMarksIo(io: any) {
  ioRef = io;
}

export interface InternalMarksFilter {
  academicYear?: string;
  year?: number;
  semester?: number;
  subjectCode?: string;
  section?: string;
  groupName?: string;
  assessmentId?: string;
  facultyId?: string;
  search?: string;
}

async function getAuthorizedAllocations(actorId: string, actorRole: string, requestedFacultyId?: string) {
  const upperRole = String(actorRole || "").toUpperCase();
  const isHod = upperRole === "ADMIN" || upperRole === "SUPER_ADMIN";

  let targetFacultyMasterId: string | undefined = requestedFacultyId;
  if (!isHod) {
    const { facultyMaster } = await resolveFacultyMaster(actorId);
    if (!facultyMaster) {
      return { isHod: false, facultyMasterId: null, allocations: [] };
    }
    targetFacultyMasterId = facultyMaster.id;
  }

  const allocations = await prisma.labAllocation.findMany({
    where: {
      isActive: true,
      ...(targetFacultyMasterId ? { facultyId: targetFacultyMasterId } : {}),
    },
    include: {
      faculty: { select: { id: true, fullName: true, title: true, employeeId: true, email: true } },
      student: {
        select: {
          id: true,
          registrationNumber: true,
          fullName: true,
          year: true,
          semester: true,
          section: true,
          group: true,
          academicYear: true,
        },
      },
    },
    orderBy: [{ subjectCode: "asc" }, { student: { registrationNumber: "asc" } }],
  });

  return { isHod, facultyMasterId: targetFacultyMasterId || null, allocations };
}

export async function getInternalMarksWorkspace(
  actorId: string,
  actorRole: string,
  filters: InternalMarksFilter = {}
) {
  const { isHod, facultyMasterId, allocations } = await getAuthorizedAllocations(
    actorId,
    actorRole,
    filters.facultyId
  );

  const academicYears = Array.from(
    new Set(allocations.map((a) => a.academicYear || "2026-2027"))
  ).sort();
  if (academicYears.length === 0) academicYears.push("2026-2027");

  const yearSemesters = Array.from(
    new Set([
      ...allocations.map((a) => `${a.year || 3}-${a.semester || 2}`),
      "3-2",
      "2-2",
    ])
  )
    .sort()
    .reverse()
    .map((code) => {
      const [y, s] = code.split("-").map(Number);
      return {
        code,
        year: y,
        semester: s,
        label:
          code === "3-2"
            ? "3-2 — III B.Tech, II Semester"
            : code === "2-2"
            ? "2-2 — II B.Tech, II Semester"
            : `${y}-${s}`,
      };
    });

  const subjectsMap = new Map<string, string>();
  for (const a of allocations) {
    subjectsMap.set(a.subjectCode, a.subjectName);
  }
  const subjects = Array.from(subjectsMap.entries()).map(([code, name]) => ({ code, name }));
  const sections = Array.from(new Set(allocations.map((a) => a.section).filter(Boolean) as string[])).sort();
  const groups = Array.from(new Set(allocations.map((a) => a.group).filter(Boolean))).sort();

  const facultyList = isHod
    ? Array.from(
        new Map(
          allocations
            .filter((a) => a.faculty)
            .map((a) => [
              a.facultyId,
              {
                id: a.facultyId,
                name: formatFacultyName(a.faculty!.title, a.faculty!.fullName),
                employeeId: a.faculty!.employeeId,
              },
            ])
        ).values()
      )
    : [];

  const activeSubject = filters.subjectCode || subjects[0]?.code || "";
  const activeYear = filters.year || 3;
  const activeSem = filters.semester || 2;
  const activeAcadYear = filters.academicYear || academicYears[0] || "2026-2027";

  const assessmentWhere: any = {};
  if (facultyMasterId) assessmentWhere.facultyId = facultyMasterId;
  if (activeSubject) assessmentWhere.subjectCode = activeSubject;
  assessmentWhere.year = activeYear;
  assessmentWhere.semester = activeSem;

  let assessments = await prisma.internalAssessment.findMany({
    where: assessmentWhere,
    orderBy: { createdAt: "asc" },
  });

  if (assessments.length === 0 && !isHod && facultyMasterId && activeSubject) {
    const created = await prisma.internalAssessment.create({
      data: {
        title: "Internal Assessment 1",
        description: "Continuous internal evaluation",
        academicYear: activeAcadYear,
        year: activeYear,
        semester: activeSem,
        subjectCode: activeSubject,
        subjectName: subjectsMap.get(activeSubject) || activeSubject,
        facultyId: facultyMasterId,
        criteria1Name: "Criteria 1",
        criteria1Max: 10,
        criteria2Name: "Criteria 2",
        criteria2Max: 10,
        criteria3Name: "Criteria 3",
        criteria3Max: 10,
        maxTotal: 30,
      },
    });
    assessments = [created];
  }

  const activeAssessment =
    assessments.find((a) => a.id === filters.assessmentId) || assessments[0] || null;

  const matchingAllocations = allocations.filter((a) => {
    if (activeSubject && a.subjectCode !== activeSubject) return false;
    if (filters.year && a.year !== Number(filters.year)) return false;
    if (filters.semester && a.semester !== Number(filters.semester)) return false;
    if (filters.section && a.section?.toUpperCase() !== filters.section.toUpperCase()) return false;
    if (filters.groupName && filters.groupName !== "ALL" && String(a.group) !== filters.groupName.toUpperCase()) {
      return false;
    }
    if (filters.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      const reg = a.student.registrationNumber.toLowerCase();
      const nm = a.student.fullName.toLowerCase();
      if (!reg.includes(q) && !nm.includes(q)) return false;
    }
    return true;
  });

  // Deduplicate students in case of multiple group allocations
  const uniqueStudents = Array.from(
    new Map(matchingAllocations.map((a) => [a.student.registrationNumber, a])).values()
  );

  const entries = activeAssessment
    ? await prisma.internalMarkEntry.findMany({
        where: { assessmentId: activeAssessment.id },
      })
    : [];
  const entryByReg = new Map(entries.map((e) => [e.registrationNumber, e]));

  const rows = uniqueStudents.map((alloc, idx) => {
    const entry = entryByReg.get(alloc.student.registrationNumber);
    return {
      sNo: idx + 1,
      studentMasterId: alloc.student.id,
      registrationNumber: alloc.student.registrationNumber,
      studentName: alloc.student.fullName,
      section: alloc.section || alloc.student.section || "-",
      group: alloc.group || alloc.student.group || "-",
      subjectCode: alloc.subjectCode,
      facultyId: alloc.facultyId,
      entryId: entry?.id || null,
      criteria1: entry?.criteria1 ?? null,
      criteria2: entry?.criteria2 ?? null,
      criteria3: entry?.criteria3 ?? null,
      totalMarks: entry?.totalMarks ?? null,
      maxTotal: activeAssessment?.maxTotal ?? 30,
      status: entry?.status || "NOT_ENTERED",
      publishedAt: entry?.publishedAt || null,
      updatedAt: entry?.updatedAt || null,
    };
  });

  const enteredRows = rows.filter((r) => r.totalMarks !== null);
  const totals = enteredRows.map((r) => Number(r.totalMarks));
  const avg = (arr: number[]) =>
    arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : 0;

  const analytics = {
    totalAssigned: rows.length,
    marksEntered: enteredRows.length,
    marksPending: rows.length - enteredRows.length,
    publishedCount: rows.filter((r) => r.status === "PUBLISHED").length,
    averageMarks: avg(totals),
    highestMarks: totals.length ? Math.max(...totals) : 0,
    lowestMarks: totals.length ? Math.min(...totals) : 0,
    criteria1Avg: avg(enteredRows.filter((r) => r.criteria1 !== null).map((r) => Number(r.criteria1))),
    criteria2Avg: avg(enteredRows.filter((r) => r.criteria2 !== null).map((r) => Number(r.criteria2))),
    criteria3Avg: avg(enteredRows.filter((r) => r.criteria3 !== null).map((r) => Number(r.criteria3))),
    distribution: {
      above80: enteredRows.filter((r) => Number(r.totalMarks) >= r.maxTotal * 0.8).length,
      between60And79: enteredRows.filter(
        (r) => Number(r.totalMarks) >= r.maxTotal * 0.6 && Number(r.totalMarks) < r.maxTotal * 0.8
      ).length,
      between40And59: enteredRows.filter(
        (r) => Number(r.totalMarks) >= r.maxTotal * 0.4 && Number(r.totalMarks) < r.maxTotal * 0.6
      ).length,
      below40: enteredRows.filter((r) => Number(r.totalMarks) < r.maxTotal * 0.4).length,
    },
  };

  const audits = activeAssessment
    ? await prisma.internalMarkAudit.findMany({
        where: { assessmentId: activeAssessment.id },
        orderBy: { createdAt: "desc" },
        take: 40,
      })
    : [];

  return {
    isHod,
    facultyMasterId,
    filters: { academicYears, yearSemesters, subjects, sections, groups, facultyList },
    assessments,
    activeAssessment,
    rows,
    analytics,
    audits,
  };
}

export async function upsertAssessmentCriteria(
  actorId: string,
  actorRole: string,
  payload: {
    assessmentId?: string;
    title: string;
    description?: string;
    academicYear?: string;
    year?: number;
    semester?: number;
    subjectCode: string;
    criteria1Name: string;
    criteria1Max: number;
    criteria2Name: string;
    criteria2Max: number;
    criteria3Name: string;
    criteria3Max: number;
  }
) {
  if (String(actorRole).toUpperCase() !== "FACULTY") {
    throw new ApiError("Only assigned faculty can configure assessment criteria", 403);
  }
  const { facultyMaster } = await resolveFacultyMaster(actorId);
  if (!facultyMaster) throw new ApiError("Faculty profile not found", 403);

  const c1Max = Number(payload.criteria1Max);
  const c2Max = Number(payload.criteria2Max);
  const c3Max = Number(payload.criteria3Max);
  if ([c1Max, c2Max, c3Max].some((n) => !Number.isFinite(n) || n <= 0 || n > 1000)) {
    throw new ApiError("Criteria maximum marks must be positive numbers", 400);
  }
  const maxTotal = Number((c1Max + c2Max + c3Max).toFixed(2));

  if (payload.assessmentId) {
    const existing = await prisma.internalAssessment.findUnique({ where: { id: payload.assessmentId } });
    if (!existing) throw new ApiError("Assessment not found", 404);
    if (existing.facultyId !== facultyMaster.id) {
      throw new ApiError("Unauthorized to edit another faculty's assessment", 403);
    }
    const updated = await prisma.internalAssessment.update({
      where: { id: existing.id },
      data: {
        title: payload.title?.trim() || existing.title,
        description: payload.description?.trim() || null,
        criteria1Name: payload.criteria1Name?.trim() || "Criteria 1",
        criteria1Max: c1Max,
        criteria2Name: payload.criteria2Name?.trim() || "Criteria 2",
        criteria2Max: c2Max,
        criteria3Name: payload.criteria3Name?.trim() || "Criteria 3",
        criteria3Max: c3Max,
        maxTotal,
      },
    });
    await prisma.internalMarkEntry.updateMany({
      where: { assessmentId: updated.id },
      data: { maxTotal },
    });
    await prisma.internalMarkAudit.create({
      data: {
        assessmentId: updated.id,
        actorId,
        action: "CRITERIA_UPDATED",
        newValues: { c1Max, c2Max, c3Max, maxTotal, title: updated.title },
      },
    });
    return updated;
  }

  const created = await prisma.internalAssessment.create({
    data: {
      title: payload.title?.trim() || "Internal Assessment",
      description: payload.description?.trim() || null,
      academicYear: payload.academicYear || "2026-2027",
      year: payload.year || 3,
      semester: payload.semester || 2,
      subjectCode: payload.subjectCode,
      facultyId: facultyMaster.id,
      criteria1Name: payload.criteria1Name?.trim() || "Criteria 1",
      criteria1Max: c1Max,
      criteria2Name: payload.criteria2Name?.trim() || "Criteria 2",
      criteria2Max: c2Max,
      criteria3Name: payload.criteria3Name?.trim() || "Criteria 3",
      criteria3Max: c3Max,
      maxTotal,
    },
  });
  await prisma.internalMarkAudit.create({
    data: {
      assessmentId: created.id,
      actorId,
      action: "ASSESSMENT_CREATED",
      newValues: { title: created.title, maxTotal },
    },
  });
  return created;
}

export async function saveInternalMarksBulk(
  actorId: string,
  actorRole: string,
  payload: {
    assessmentId: string;
    publish?: boolean;
    reason?: string;
    entries: Array<{
      registrationNumber: string;
      criteria1: number | null;
      criteria2: number | null;
      criteria3: number | null;
    }>;
  }
) {
  if (String(actorRole).toUpperCase() !== "FACULTY") {
    throw new ApiError("Only assigned faculty can enter or publish marks", 403);
  }
  const { facultyMaster } = await resolveFacultyMaster(actorId);
  if (!facultyMaster) throw new ApiError("Faculty profile not found", 403);

  const assessment = await prisma.internalAssessment.findUnique({
    where: { id: payload.assessmentId },
  });
  if (!assessment) throw new ApiError("Assessment not found", 404);
  if (assessment.facultyId !== facultyMaster.id) {
    throw new ApiError("You are not authorized to modify another faculty's assessment", 403);
  }

  const regNos = payload.entries.map((e) => e.registrationNumber.trim().toUpperCase());
  const assignedAllocs = await prisma.labAllocation.findMany({
    where: {
      facultyId: facultyMaster.id,
      subjectCode: assessment.subjectCode,
      isActive: true,
      student: { registrationNumber: { in: regNos } },
    },
    include: {
      student: { select: { id: true, registrationNumber: true, fullName: true, section: true, group: true } },
    },
  });
  const allocMap = new Map(assignedAllocs.map((a) => [a.student.registrationNumber.toUpperCase(), a]));

  const existingEntries = await prisma.internalMarkEntry.findMany({
    where: { assessmentId: assessment.id, registrationNumber: { in: regNos } },
  });
  const existingMap = new Map(existingEntries.map((e) => [e.registrationNumber.toUpperCase(), e]));

  for (const item of payload.entries) {
    const reg = item.registrationNumber.trim().toUpperCase();
    if (!allocMap.has(reg)) {
      throw new ApiError(`Student ${reg} is not assigned to you for ${assessment.subjectCode}`, 403);
    }
    const validateMark = (val: number | null, max: number, label: string) => {
      if (val === null || val === undefined || val === ("" as any)) return;
      const num = Number(val);
      if (!Number.isFinite(num) || num < 0 || num > max) {
        throw new ApiError(`${reg}: ${label} (${num}) must be between 0 and ${max}`, 400);
      }
    };
    validateMark(item.criteria1, assessment.criteria1Max, assessment.criteria1Name);
    validateMark(item.criteria2, assessment.criteria2Max, assessment.criteria2Name);
    validateMark(item.criteria3, assessment.criteria3Max, assessment.criteria3Name);

    const prev = existingMap.get(reg);
    if (prev?.status === "PUBLISHED") {
      const changed =
        prev.criteria1 !== item.criteria1 ||
        prev.criteria2 !== item.criteria2 ||
        prev.criteria3 !== item.criteria3;
      if (changed && !payload.reason?.trim()) {
        throw new ApiError(`Mandatory reason is required to update published marks for ${reg}`, 400);
      }
    }
  }

  const now = new Date();
  const nextStatus = payload.publish ? "PUBLISHED" : undefined;

  const saved = await prisma.$transaction(async (tx) => {
    const results: any[] = [];
    for (const item of payload.entries) {
      const reg = item.registrationNumber.trim().toUpperCase();
      const alloc = allocMap.get(reg)!;
      const prev = existingMap.get(reg);

      const c1 = item.criteria1 === null || item.criteria1 === undefined ? null : Number(item.criteria1);
      const c2 = item.criteria2 === null || item.criteria2 === undefined ? null : Number(item.criteria2);
      const c3 = item.criteria3 === null || item.criteria3 === undefined ? null : Number(item.criteria3);
      const hasAny = c1 !== null || c2 !== null || c3 !== null;
      const totalMarks = hasAny ? Number(((c1 ?? 0) + (c2 ?? 0) + (c3 ?? 0)).toFixed(2)) : null;

      const finalStatus = nextStatus || prev?.status || "DRAFT";
      const entry = await tx.internalMarkEntry.upsert({
        where: { assessmentId_registrationNumber: { assessmentId: assessment.id, registrationNumber: reg } },
        create: {
          assessmentId: assessment.id,
          studentMasterId: alloc.student.id,
          registrationNumber: reg,
          studentName: alloc.student.fullName,
          section: alloc.section || alloc.student.section,
          groupName: alloc.group || alloc.student.group,
          subjectCode: assessment.subjectCode,
          facultyId: facultyMaster.id,
          criteria1: c1,
          criteria2: c2,
          criteria3: c3,
          totalMarks,
          maxTotal: assessment.maxTotal,
          status: finalStatus,
          publishedAt: finalStatus === "PUBLISHED" ? now : null,
          updatedBy: actorId,
        },
        update: {
          criteria1: c1,
          criteria2: c2,
          criteria3: c3,
          totalMarks,
          maxTotal: assessment.maxTotal,
          status: finalStatus,
          publishedAt: finalStatus === "PUBLISHED" ? prev?.publishedAt || now : prev?.publishedAt,
          updatedBy: actorId,
        },
      });
      results.push(entry);

      await tx.internalMarkAudit.create({
        data: {
          assessmentId: assessment.id,
          entryId: entry.id,
          registrationNumber: reg,
          actorId,
          action:
            prev?.status === "PUBLISHED"
              ? "PUBLISHED_UPDATED"
              : finalStatus === "PUBLISHED"
              ? "PUBLISHED"
              : "DRAFT_SAVED",
          reason: payload.reason?.trim() || null,
          previousValues: prev
            ? { c1: prev.criteria1, c2: prev.criteria2, c3: prev.criteria3, total: prev.totalMarks }
            : undefined,
          newValues: { c1, c2, c3, total: totalMarks },
        },
      });
    }
    return results;
  });

  // Notify students when marks are published or published marks updated
  const publishedEntries = saved.filter((e) => e.status === "PUBLISHED");
  if (publishedEntries.length > 0) {
    const users = await prisma.user.findMany({
      where: { registrationNumber: { in: publishedEntries.map((e) => e.registrationNumber) } },
      select: { id: true, registrationNumber: true },
    });
    const userByReg = new Map(users.map((u) => [u.registrationNumber!.toUpperCase(), u.id]));
    const notifs = publishedEntries
      .map((e) => {
        const uid = userByReg.get(e.registrationNumber);
        if (!uid) return null;
        return {
          userId: uid,
          type: "INFO" as const,
          title: `Internal Marks Published: ${assessment.subjectCode}`,
          content: `${assessment.title}: ${e.totalMarks ?? 0}/${assessment.maxTotal} marks published.`,
          link: "/student/internal-marks",
        };
      })
      .filter((n): n is NonNullable<typeof n> => Boolean(n));

    if (notifs.length > 0) {
      await prisma.notification.createMany({ data: notifs, skipDuplicates: true });
      for (const n of notifs) {
        ioRef?.to(`user:${n.userId}`).emit("notification:new", n);
      }
    }
  }

  return { count: saved.length, entries: saved };
}

export async function getStudentPublishedInternalMarks(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { registrationNumber: true },
  });
  if (!user?.registrationNumber) return [];

  const entries = await prisma.internalMarkEntry.findMany({
    where: {
      registrationNumber: user.registrationNumber.toUpperCase(),
      status: "PUBLISHED",
    },
    include: {
      assessment: true,
    },
    orderBy: [{ subjectCode: "asc" }, { publishedAt: "desc" }],
  });

  const facultyIds = Array.from(new Set(entries.map((e) => e.facultyId)));
  const facultyRows = await prisma.facultyMaster.findMany({
    where: { id: { in: facultyIds } },
    select: { id: true, fullName: true, title: true },
  });
  const facMap = new Map(facultyRows.map((f) => [f.id, formatFacultyName(f.title, f.fullName)]));

  return entries.map((e) => ({
    id: e.id,
    subjectCode: e.subjectCode,
    subjectName: e.assessment.subjectName || e.subjectCode,
    assessmentTitle: e.assessment.title,
    facultyName: facMap.get(e.facultyId) || "Assigned Faculty",
    criteria1Name: e.assessment.criteria1Name,
    criteria1Max: e.assessment.criteria1Max,
    criteria1: e.criteria1,
    criteria2Name: e.assessment.criteria2Name,
    criteria2Max: e.assessment.criteria2Max,
    criteria2: e.criteria2,
    criteria3Name: e.assessment.criteria3Name,
    criteria3Max: e.assessment.criteria3Max,
    criteria3: e.criteria3,
    totalMarks: e.totalMarks ?? 0,
    maxTotal: e.maxTotal,
    percentage: e.maxTotal > 0 ? Math.round(((e.totalMarks ?? 0) / e.maxTotal) * 100) : 0,
    publishedAt: e.publishedAt,
  }));
}

export async function exportInternalMarksBuffer(
  actorId: string,
  actorRole: string,
  filters: InternalMarksFilter,
  format: "excel" | "pdf"
) {
  const ws = await getInternalMarksWorkspace(actorId, actorRole, filters);
  const a = ws.activeAssessment;
  const c1 = a?.criteria1Name || "Criteria 1";
  const c2 = a?.criteria2Name || "Criteria 2";
  const c3 = a?.criteria3Name || "Criteria 3";

  if (format === "excel") {
    const headers = [
      "S.No",
      "Registration Number",
      "Student Name",
      "Section",
      "Group",
      c1,
      c2,
      c3,
      "Total Marks",
      "Max Total",
      "Status",
    ];
    const csvRows = ws.rows.map((r) =>
      [
        r.sNo,
        r.registrationNumber,
        `"${String(r.studentName || "").replace(/"/g, '""')}"`,
        r.section,
        r.group,
        r.criteria1 ?? "",
        r.criteria2 ?? "",
        r.criteria3 ?? "",
        r.totalMarks ?? "",
        r.maxTotal,
        r.status,
      ].join(",")
    );
    return {
      contentType: "text/csv; charset=utf-8",
      filename: `rgmcse-internal-marks-${a?.subjectCode || "all"}.csv`,
      buffer: Buffer.from("\uFEFF" + [headers.join(","), ...csvRows].join("\n"), "utf8"),
    };
  }

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 36 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(13).fillColor("#2D493B").text("RGMCET — Department of Computer Science & Engineering", { align: "center" });
    doc.fontSize(11).fillColor("#111111").text(`Internal Marks Report: ${a?.subjectCode || ""} — ${a?.title || ""}`, { align: "center" });
    doc.moveDown(0.5);
    doc.fontSize(8.5).text(`Total: ${ws.analytics.totalAssigned} | Entered: ${ws.analytics.marksEntered} | Published: ${ws.analytics.publishedCount} | Avg: ${ws.analytics.averageMarks}/${a?.maxTotal ?? 30}`);
    doc.moveDown(0.7);

    doc.fontSize(8).text(`S.No | Reg.No | Name | Sec | ${c1} | ${c2} | ${c3} | Total | Status`);
    doc.moveTo(36, doc.y + 2).lineTo(558, doc.y + 2).stroke();
    doc.moveDown(0.4);
    for (const r of ws.rows) {
      doc.fontSize(8).text(
        `${r.sNo} | ${r.registrationNumber} | ${r.studentName.slice(0, 22)} | ${r.section}-${r.group} | ${r.criteria1 ?? "-"} | ${r.criteria2 ?? "-"} | ${r.criteria3 ?? "-"} | ${r.totalMarks ?? "-"}/${r.maxTotal} | ${r.status}`
      );
    }
    doc.end();
  });

  return {
    contentType: "application/pdf",
    filename: `rgmcse-internal-marks-${a?.subjectCode || "all"}.pdf`,
    buffer,
  };
}

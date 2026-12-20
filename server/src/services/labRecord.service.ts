import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { logger } from "../lib/logger";
import { formatFacultyName } from "../utils/formatters";

function loadPDFDocument(): any {
  return require("pdfkit");
}

function loadQRCode(): any {
  return require("qrcode");
}

function loadJSZip(): any {
  return require("jszip");
}

const STORAGE_DIR =
  process.env.LAB_RECORD_STORAGE_DIR ||
  path.resolve(__dirname, "../../storage/lab-records");

const inflightPdfJobs = new Set<string>();

async function ensureStorageDir() {
  await fs.mkdir(STORAGE_DIR, { recursive: true });
}

function formatIst(d: Date | null | undefined): string {
  if (!d) return "Not Available";
  return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";
}

async function getAssignedProblemsForSubject(subjectCode: string, subjectName: string) {
  const problems = await prisma.problem.findMany({
    where: {
      isPublished: true,
      deletedAt: null,
      OR: [
        { title: { contains: subjectCode, mode: "insensitive" } },
        { title: { contains: subjectName.replace(/ Lab$/i, ""), mode: "insensitive" } },
      ],
    },
    orderBy: { createdAt: "asc" },
    include: {
      testCases: {
        where: { isSample: true },
        orderBy: { orderIndex: "asc" },
        take: 1,
      },
    },
  });
  return problems;
}

export async function syncStudentLabCompletions(studentUserId: string) {
  const user = await prisma.user.findUnique({
    where: { id: studentUserId },
    select: { id: true, registrationNumber: true },
  });
  if (!user?.registrationNumber) return [];

  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber: user.registrationNumber },
    include: {
      allocations: {
        where: { isActive: true },
        include: {
          faculty: { select: { id: true, fullName: true, employeeId: true, title: true } },
        },
      },
    },
  });
  if (!studentMaster) return [];

  // Batch-fetch assigned problems, student submissions, and existing records to eliminate N+1 queries
  const [problemsByAlloc, existingRecs] = await Promise.all([
    Promise.all(
      studentMaster.allocations.map((alloc) =>
        getAssignedProblemsForSubject(alloc.subjectCode, alloc.subjectName)
      )
    ),
    prisma.laboratoryRecord.findMany({
      where: { labAllocationId: { in: studentMaster.allocations.map((a) => a.id) } },
    }),
  ]);

  const allProblemIds = Array.from(
    new Set(problemsByAlloc.flatMap((list) => list.map((p) => p.id)))
  );
  const allSubs =
    allProblemIds.length > 0
      ? await prisma.submission.findMany({
          where: { userId: user.id, problemId: { in: allProblemIds } },
          select: { problemId: true, status: true },
        })
      : [];

  const acceptedSet = new Set(
    allSubs.filter((s) => s.status === "ACCEPTED" && s.problemId).map((s) => s.problemId!)
  );
  const attemptedSet = new Set(
    allSubs.filter((s) => s.status !== "ACCEPTED" && s.problemId).map((s) => s.problemId!)
  );
  const existingMap = new Map(existingRecs.map((r) => [r.labAllocationId, r]));

  const records = [];
  for (let i = 0; i < studentMaster.allocations.length; i++) {
    const alloc = studentMaster.allocations[i];
    const problems = problemsByAlloc[i];
    const totalPrograms = problems.length;
    const completedPrograms = problems.filter((p) => acceptedSet.has(p.id)).length;
    const failedPrograms = problems.filter(
      (p) => !acceptedSet.has(p.id) && attemptedSet.has(p.id)
    ).length;

    const pendingPrograms = Math.max(0, totalPrograms - completedPrograms);
    const completionPct =
      totalPrograms > 0 ? Math.round((completedPrograms / totalPrograms) * 100) : 0;
    const isCompleted = totalPrograms > 0 && completedPrograms === totalPrograms;

    const existing = existingMap.get(alloc.id);

    let pdfStatus = existing?.pdfStatus || "NOT_ELIGIBLE";
    if (!isCompleted) {
      pdfStatus = "NOT_ELIGIBLE";
    } else if (!existing || existing.pdfStatus === "NOT_ELIGIBLE") {
      pdfStatus = "GENERATING";
    } else if (
      existing.pdfStatus === "READY" &&
      existing.completedPrograms !== completedPrograms
    ) {
      pdfStatus = "UPDATE_AVAILABLE";
    }

    const record = await prisma.laboratoryRecord.upsert({
      where: {
        labAllocationId_academicYear_semester: {
          labAllocationId: alloc.id,
          academicYear: alloc.academicYear,
          semester: alloc.semester,
        },
      },
      create: {
        studentMasterId: studentMaster.id,
        labAllocationId: alloc.id,
        subjectCode: alloc.subjectCode,
        subjectName: alloc.subjectName,
        academicYear: alloc.academicYear,
        semester: alloc.semester,
        totalPrograms,
        completedPrograms,
        pendingPrograms,
        failedPrograms,
        completionPct,
        completionStatus: isCompleted ? "COMPLETED" : "IN_PROGRESS",
        pdfStatus: pdfStatus as any,
      },
      update: {
        totalPrograms,
        completedPrograms,
        pendingPrograms,
        failedPrograms,
        completionPct,
        completionStatus: isCompleted ? "COMPLETED" : "IN_PROGRESS",
        pdfStatus: pdfStatus as any,
      },
    });

    if (isCompleted && (record.pdfStatus === "GENERATING" || !record.storageKey)) {
      enqueueLabRecordPdfGeneration(record.id);
    }

    records.push({
      ...record,
      facultyName: alloc.faculty
        ? formatFacultyName(alloc.faculty.title, alloc.faculty.fullName)
        : "Not Available",
      registrationNumber: studentMaster.registrationNumber,
    });
  }

  return records;
}

export function enqueueLabRecordPdfGeneration(recordId: string) {
  if (inflightPdfJobs.has(recordId)) return;
  inflightPdfJobs.add(recordId);
  setImmediate(() => {
    generateLabRecordPdf(recordId)
      .catch((err) => {
        logger.error("[LabRecordPDF] Async generation failed", {
          recordId,
          error: err?.message,
        });
      })
      .finally(() => {
        inflightPdfJobs.delete(recordId);
      });
  });
}

function drawWatermarkAndFooter(
  doc: any,
  regNo: string,
  labName: string,
  pageNumber: number
) {
  const { width, height } = doc.page;
  doc.save();
  doc.opacity(0.08);
  doc.fillColor("#857671");
  doc.fontSize(26);
  // Repeated diagonal watermark at 40 degrees behind document content
  for (let y = 140; y < height - 60; y += 220) {
    for (let x = 60; x < width - 60; x += 240) {
      doc.save();
      doc.translate(x, y);
      doc.rotate(-40);
      doc.text(regNo, 0, 0, { lineBreak: false });
      doc.restore();
    }
  }
  doc.restore();

  // Footer
  doc.save();
  doc.opacity(1);
  doc.fontSize(8).fillColor("#625650");
  doc.text(
    `RGMCSE Compiler  |  ${regNo}  |  ${labName}  |  Page ${pageNumber}`,
    45,
    height - 32,
    { width: width - 90, align: "center", lineBreak: false }
  );
  doc.restore();
}

export async function generateLabRecordPdf(recordId: string) {
  await ensureStorageDir();

  const record = await prisma.laboratoryRecord.findUnique({ where: { id: recordId } });
  if (!record) throw new ApiError("Laboratory record not found", 404);
  if (record.totalPrograms === 0) {
    throw new ApiError("Cannot generate record for a laboratory with zero assigned programs", 400);
  }

  await prisma.laboratoryRecord.update({
    where: { id: recordId },
    data: { pdfStatus: "GENERATING", lastError: null },
  });

  try {
    const student = await prisma.studentMaster.findUnique({
      where: { id: record.studentMasterId },
    });
    const alloc = await prisma.labAllocation.findUnique({
      where: { id: record.labAllocationId },
      include: { faculty: true },
    });
    if (!student || !alloc) throw new Error("Official student or allocation record missing");

    const user = await prisma.user.findUnique({
      where: { registrationNumber: student.registrationNumber },
      select: { id: true },
    });

    const problems = await getAssignedProblemsForSubject(record.subjectCode, record.subjectName);
    const acceptedSubs = user
      ? await prisma.submission.findMany({
          where: {
            userId: user.id,
            problemId: { in: problems.map((p) => p.id) },
            status: "ACCEPTED",
          },
          orderBy: { submittedAt: "desc" },
        })
      : [];

    const bestSubByProblem = new Map<string, any>();
    for (const s of acceptedSubs) {
      if (s.problemId && !bestSubByProblem.has(s.problemId)) {
        bestSubByProblem.set(s.problemId, s);
      }
    }

    const generatedAt = new Date();
    const nextVersion = record.storageKey ? record.recordVersion + 1 : record.recordVersion;
    const qrPayload = JSON.stringify({
      recordId: record.id,
      regNo: student.registrationNumber,
      subject: record.subjectCode,
      version: nextVersion,
    });
    const QRCode = loadQRCode();
    const qrDataUrl = await QRCode.toDataURL(qrPayload, { width: 90, margin: 1 });
    const qrBuffer = Buffer.from(qrDataUrl.split(",")[1], "base64");

    const PDFDocument = loadPDFDocument();
    const doc = new PDFDocument({ size: "A4", margin: 45, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));

    let pageNum = 1;
    drawWatermarkAndFooter(doc, student.registrationNumber, record.subjectName, pageNum);
    doc.on("pageAdded", () => {
      pageNum++;
      drawWatermarkAndFooter(doc, student.registrationNumber, record.subjectName, pageNum);
    });

    // Cover / Header
    doc.fontSize(13).fillColor("#4E413B").text("RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING & TECHNOLOGY", { align: "center" });
    doc.fontSize(10).fillColor("#625650").text("Department of Computer Science and Engineering", { align: "center" });
    doc.fontSize(10).fillColor("#FF6D24").text("RGMCSE Compiler — LABORATORY PROGRAM RECORD", { align: "center" });
    doc.moveDown(0.8);
    doc.fontSize(16).fillColor("#4E413B").text(record.subjectName, { align: "center" });
    doc.fontSize(10).fillColor("#625650").text(`Subject Code: ${record.subjectCode}`, { align: "center" });
    doc.moveDown(1);

    const facultyName = alloc.faculty
      ? formatFacultyName(alloc.faculty.title, alloc.faculty.fullName)
      : "Not Available";

    const metaRows: Array<[string, string]> = [
      ["Student Name", student.fullName || "Not Available"],
      ["Registration Number", student.registrationNumber],
      ["Department", student.department || "CSE"],
      ["Batch / Academic Year", `${student.batch || "Not Available"} / ${record.academicYear}`],
      ["Year / Semester", `Year ${student.year} / Semester ${record.semester}`],
      ["Section / Group", `${student.section || "Not Available"} / Group ${student.group}`],
      ["Assigned Faculty", facultyName],
      ["Programs Completed", `${record.completedPrograms} / ${record.totalPrograms} (${record.completionPct}%)`],
      ["Approval Status", record.approvalStatus],
      ["Record ID / Version", `${record.id} (v${nextVersion})`],
      ["Generated At", formatIst(generatedAt)],
    ];

    const startY = doc.y;
    for (const [k, v] of metaRows) {
      doc.fontSize(9).fillColor("#625650").text(`${k}:`, 45, doc.y, { continued: true, width: 150 });
      doc.fillColor("#241810").text(` ${v}`);
    }

    doc.image(qrBuffer, doc.page.width - 135, startY, { width: 85 });
    doc.moveDown(1.2);

    // Structured Index
    doc.fontSize(12).fillColor("#4E413B").text("Index of Laboratory Experiments", { underline: true });
    doc.moveDown(0.4);
    const indexEntries: Array<{ idx: number; title: string; date: string; status: string; page: number }> = [];

    // Estimate page numbers cleanly by recording actual page numbers when rendering experiments
    const indexStartY = doc.y;
    doc.fontSize(8.5).fillColor("#625650").text("S.No  |  Experiment Title  |  Completion Date  |  Status");
    doc.moveDown(0.3);

    problems.forEach((prob, idx) => {
      const sub = bestSubByProblem.get(prob.id);
      const dateStr = sub ? formatIst(sub.submittedAt) : "Not Available";
      const statusStr = sub ? sub.status : "PENDING";
      indexEntries.push({ idx: idx + 1, title: prob.title, date: dateStr, status: statusStr, page: 0 });
      doc.fontSize(8.5).fillColor("#241810").text(`${idx + 1}.  ${prob.title}  —  ${dateStr}  [${statusStr}]`);
    });

    // Experiments Content
    for (let i = 0; i < problems.length; i++) {
      const prob = problems[i];
      const sub = bestSubByProblem.get(prob.id);
      doc.addPage();

      doc.fontSize(12).fillColor("#4E413B").text(`Experiment ${i + 1}: ${prob.title}`);
      doc.fontSize(8.5).fillColor("#625650").text(
        `Difficulty: ${prob.difficulty}  |  Language: ${sub?.language || "Not Available"}  |  Status: ${sub?.status || "PENDING"}  |  Completed: ${sub ? formatIst(sub.submittedAt) : "Not Available"}`
      );
      doc.moveDown(0.5);

      doc.fontSize(9.5).fillColor("#4E413B").text("Aim / Problem Statement:", { underline: true });
      doc.fontSize(9).fillColor("#241810").text(prob.description || "Not Available");
      doc.moveDown(0.5);

      if (sub) {
        doc.fontSize(9.5).fillColor("#4E413B").text("Accepted Student Source Code:", { underline: true });
        doc.moveDown(0.2);
        doc.font("Courier").fontSize(8).fillColor("#241810").text(sub.code || "", {
          width: doc.page.width - 90,
        });
        doc.font("Helvetica");
        doc.moveDown(0.5);

        const sampleInput = prob.testCases?.[0]?.input;
        if (sampleInput) {
          doc.fontSize(9.5).fillColor("#4E413B").text("Sample Input:", { underline: true });
          doc.font("Courier").fontSize(8).fillColor("#241810").text(sampleInput);
          doc.font("Helvetica");
          doc.moveDown(0.4);
        }

        doc.fontSize(9.5).fillColor("#4E413B").text("Recorded Evaluation Summary:", { underline: true });
        doc.fontSize(8.5).fillColor("#241810").text(
          `Verdict: ${sub.status}  |  Score: ${sub.score}  |  Test Cases Passed: ${sub.passedTestCases}/${sub.totalTestCases}  |  Execution Time: ${sub.executionTime ?? "N/A"} ms`
        );
      }
    }

    const pdfBuffer: Buffer = await new Promise((resolve, reject) => {
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);
      doc.end();
    });

    const checksumSha256 = crypto.createHash("sha256").update(pdfBuffer).digest("hex");
    const filename = `${student.registrationNumber}_${record.subjectCode}_v${nextVersion}.pdf`;
    const filePath = path.join(STORAGE_DIR, filename);
    await fs.writeFile(filePath, pdfBuffer);

    return await prisma.laboratoryRecord.update({
      where: { id: recordId },
      data: {
        pdfStatus: "READY",
        storageKey: filename,
        checksumSha256,
        recordVersion: nextVersion,
        generatedAt,
        lastError: null,
      },
    });
  } catch (err: any) {
    await prisma.laboratoryRecord.update({
      where: { id: recordId },
      data: { pdfStatus: "FAILED", lastError: err?.message || "PDF generation failed" },
    });
    throw err;
  }
}

export async function getAuthorizedLabRecordPdf(recordId: string, userId: string, role: string) {
  const record = await prisma.laboratoryRecord.findUnique({ where: { id: recordId } });
  if (!record) throw new ApiError("Laboratory record not found", 404);

  const student = await prisma.studentMaster.findUnique({
    where: { id: record.studentMasterId },
    select: { registrationNumber: true },
  });
  const alloc = await prisma.labAllocation.findUnique({
    where: { id: record.labAllocationId },
    include: { faculty: { select: { email: true } } },
  });

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { registrationNumber: true, email: true, role: true },
  });
  if (!user) throw new ApiError("Unauthorized", 401);

  const upperRole = String(role).toUpperCase();
  if (upperRole === "STUDENT") {
    if (user.registrationNumber !== student?.registrationNumber) {
      throw new ApiError("You are only authorized to access your own laboratory records", 403);
    }
  } else if (upperRole === "FACULTY") {
    if (alloc?.faculty?.email?.toLowerCase() !== user.email.toLowerCase()) {
      throw new ApiError("You are only authorized to access records for your assigned students", 403);
    }
  }

  if (!record.storageKey || record.pdfStatus !== "READY") {
    throw new ApiError("PDF is not ready yet", 404);
  }

  const filePath = path.join(STORAGE_DIR, record.storageKey);
  const buffer = await fs.readFile(filePath);
  const downloadName = `${student?.registrationNumber || "STUDENT"}_${record.subjectCode}_Lab_Record.pdf`;
  return { buffer, downloadName, record };
}

export async function listFacultyLabRecords(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) throw new ApiError("User not found", 404);
  const faculty = await prisma.facultyMaster.findFirst({
    where: { email: { equals: user.email, mode: "insensitive" } },
  });
  if (!faculty) return [];

  const allocs = await prisma.labAllocation.findMany({
    where: { facultyId: faculty.id, isActive: true },
    include: {
      student: { select: { id: true, registrationNumber: true, fullName: true, section: true, group: true } },
    },
    take: 500,
  });

  const records = await prisma.laboratoryRecord.findMany({
    where: { labAllocationId: { in: allocs.map((a) => a.id) } },
    orderBy: { updatedAt: "desc" },
  });
  const recMap = new Map(records.map((r) => [r.labAllocationId, r]));

  return allocs.map((a) => {
    const rec = recMap.get(a.id);
    return {
      id: rec?.id || null,
      labAllocationId: a.id,
      studentName: a.student.fullName,
      registrationNumber: a.student.registrationNumber,
      section: a.student.section,
      group: a.student.group,
      subjectCode: a.subjectCode,
      subjectName: a.subjectName,
      completedPrograms: rec?.completedPrograms ?? 0,
      totalPrograms: rec?.totalPrograms ?? 0,
      completionPct: rec?.completionPct ?? 0,
      pdfStatus: rec?.pdfStatus ?? "NOT_ELIGIBLE",
      generatedAt: rec?.generatedAt ?? null,
      approvalStatus: rec?.approvalStatus ?? "PENDING",
    };
  });
}

export async function listHodLabRecords(params: {
  page: number;
  limit: number;
  search?: string;
  subjectCode?: string;
  pdfStatus?: string;
  approvalStatus?: string;
}) {
  const allocWhere: any = { isActive: true };
  if (params.subjectCode) allocWhere.subjectCode = params.subjectCode;
  if (params.search?.trim()) {
    const q = params.search.trim();
    allocWhere.student = {
      OR: [
        { registrationNumber: { contains: q, mode: "insensitive" } },
        { fullName: { contains: q, mode: "insensitive" } },
      ],
    };
  }
  if (params.pdfStatus && params.pdfStatus !== "NOT_ELIGIBLE") {
    allocWhere.labRecords = { some: { pdfStatus: params.pdfStatus } };
  }
  if (params.approvalStatus && params.approvalStatus !== "PENDING") {
    allocWhere.labRecords = { some: { approvalStatus: params.approvalStatus } };
  }

  const [
    totalStudents,
    totalAllocations,
    filteredTotal,
    completedRecords,
    readyPdfs,
    approvedRecords,
    pendingApproval,
    allocs,
    mlProgsCount,
    cnsProgsCount,
  ] = await Promise.all([
    prisma.studentMaster.count(),
    prisma.labAllocation.count({ where: { isActive: true } }),
    prisma.labAllocation.count({ where: allocWhere }),
    prisma.laboratoryRecord.count({ where: { completionStatus: "COMPLETED" } }),
    prisma.laboratoryRecord.count({ where: { pdfStatus: "READY" } }),
    prisma.laboratoryRecord.count({ where: { approvalStatus: "APPROVED" } }),
    prisma.laboratoryRecord.count({ where: { pdfStatus: "READY", approvalStatus: "PENDING" } }),
    prisma.labAllocation.findMany({
      where: allocWhere,
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      orderBy: [{ student: { registrationNumber: "asc" } }, { subjectCode: "asc" }],
      include: {
        student: { select: { id: true, registrationNumber: true, fullName: true, section: true, group: true } },
        faculty: { select: { fullName: true, employeeId: true } },
      },
    }),
    getAssignedProblemsForSubject("ML", "Machine Learning Lab").then((p) => p.length),
    getAssignedProblemsForSubject("CNS", "Cryptography and Network Security Lab").then((p) => p.length),
  ]);

  const existingRecs = await prisma.laboratoryRecord.findMany({
    where: { labAllocationId: { in: allocs.map((a) => a.id) } },
    orderBy: { updatedAt: "desc" },
  });
  const recMap = new Map(existingRecs.map((r) => [r.labAllocationId, r]));

  const rows = allocs.map((a) => {
    const rec = recMap.get(a.id);
    const defaultTotal = a.subjectCode === "ML" ? mlProgsCount : a.subjectCode === "CNS" ? cnsProgsCount : 0;
    const totalPrograms = rec?.totalPrograms && rec.totalPrograms > 0 ? rec.totalPrograms : defaultTotal;
    const completedPrograms = rec?.completedPrograms ?? 0;
    const completionPct =
      totalPrograms > 0 ? Math.min(100, Math.round((completedPrograms / totalPrograms) * 100)) : 0;

    return {
      id: rec?.id || null,
      labAllocationId: a.id,
      studentMasterId: a.student.id,
      registrationNumber: a.student.registrationNumber,
      studentName: a.student.fullName,
      section: a.student.section || "-",
      group: a.student.group || "-",
      subjectCode: a.subjectCode,
      subjectName: a.subjectName,
      facultyName: a.faculty.fullName || a.faculty.employeeId,
      completedPrograms,
      totalPrograms,
      completionPct,
      completionStatus: rec?.completionStatus ?? (totalPrograms === 0 ? "NO_PROGRAMS" : "IN_PROGRESS"),
      pdfStatus: rec?.pdfStatus ?? "NOT_ELIGIBLE",
      generatedAt: rec?.generatedAt ?? null,
      approvalStatus: rec?.approvalStatus ?? "PENDING",
    };
  });

  return {
    stats: {
      totalStudents,
      totalRecords: totalAllocations,
      completedRecords,
      readyPdfs,
      approvedRecords,
      pendingApproval,
    },
    records: rows,
    total: filteredTotal,
    page: params.page,
    totalPages: Math.max(1, Math.ceil(filteredTotal / params.limit)),
  };
}

export async function buildBulkLabRecordsZip(recordIds: string[], userId: string, role: string) {
  const JSZip = loadJSZip();
  const zip = new JSZip();
  let added = 0;

  for (const id of recordIds.slice(0, 100)) {
    try {
      const { buffer, downloadName } = await getAuthorizedLabRecordPdf(id, userId, role);
      zip.file(downloadName, buffer);
      added++;
    } catch {
      // skip unauthorized or not-ready files
    }
  }

  if (added === 0) {
    throw new ApiError("No ready laboratory record PDFs available for bulk download", 404);
  }

  return zip.generateAsync({ type: "nodebuffer" });
}

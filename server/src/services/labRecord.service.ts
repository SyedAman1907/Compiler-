import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { logger } from "../lib/logger";
import { formatFacultyName } from "../utils/formatters";
import { isLegitimateLabExperiment } from "./labProgramLibrary.service";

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

const BRANDING_DIR = path.resolve(__dirname, "../../assets/branding");
const RGMCET_LOGO_PATH = path.join(BRANDING_DIR, "rgmcet-logo.jpg");
const CSE_LOGO_PATH = path.join(BRANDING_DIR, "cse-logo.png");

const inflightPdfPromises = new Map<string, Promise<{ record: any; buffer: Buffer }>>();

// Forest-green, charcoal, white & subtle gold palette
const THEME = {
  forest: "#14452F",
  forestLight: "#EBF3EE",
  charcoal: "#1F2937",
  muted: "#4B5563",
  gold: "#B48A3E",
  border: "#D1D5DB",
  codeBg: "#F8FAFC",
  amber: "#B45309",
  amberBg: "#FEF3C7",
  greenText: "#166534",
  white: "#FFFFFF",
};

async function ensureStorageDir() {
  await fs.mkdir(STORAGE_DIR, { recursive: true });
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function formatIst(d: Date | null | undefined): string {
  if (!d) return "Not Available";
  return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";
}

function sanitizeFacultyEmail(email?: string | null): string | null {
  if (!email) return null;
  if (email.toLowerCase().endsWith("@college.edu")) return null;
  return email;
}

/**
 * Pure eligibility evaluator: strictly greater than 70% using unrounded percentage.
 */
export function evaluateLabRecordEligibility(completedPrograms: number, totalPrograms: number) {
  const safeTotal = Math.max(0, Number(totalPrograms) || 0);
  const safeCompleted = Math.min(safeTotal, Math.max(0, Number(completedPrograms) || 0));
  const rawPct = safeTotal > 0 ? (safeCompleted / safeTotal) * 100 : 0;
  const eligible = safeTotal > 0 && rawPct > 70;
  const isComplete = safeTotal > 0 && safeCompleted === safeTotal;
  const displayPct = Math.round(rawPct * 10) / 10;
  return { rawPct, displayPct, eligible, isComplete };
}

export interface AssignedExperiment {
  canonicalId: string;
  sourceType: "QUESTION" | "PROBLEM";
  id: string;
  experimentNumber: number;
  title: string;
  description: string;
  inputFormat: string | null;
  outputFormat: string | null;
  constraints: string | null;
  difficulty: string;
  maxMarks: number;
  sampleInput: string | null;
}

export async function getAssignedExperimentsForSubject(
  subjectCode: string,
  subjectName: string
): Promise<AssignedExperiment[]> {
  const codeUpper = subjectCode.toUpperCase();
  const cleanName = subjectName.replace(/ Lab$/i, "").trim();

  const subject = await prisma.subject.findFirst({
    where: { code: codeUpper },
    select: { id: true },
  });

  const [questions, problems] = await Promise.all([
    subject
      ? prisma.question.findMany({
          where: { isPublished: true, subjectId: subject.id },
          orderBy: [{ createdAt: "asc" }, { title: "asc" }],
          include: {
            testCases: {
              where: { isHidden: false },
              orderBy: { orderIndex: "asc" },
              take: 1,
            },
          },
        })
      : Promise.resolve([]),
    prisma.problem.findMany({
      where: {
        isPublished: true,
        deletedAt: null,
        OR: [
          { title: { contains: subjectCode, mode: "insensitive" } },
          ...(cleanName ? [{ title: { contains: cleanName, mode: "insensitive" as const } }] : []),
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
    }),
  ]);

  const seen = new Set<string>();
  const combined: AssignedExperiment[] = [];

  for (const q of questions) {
    if (!isLegitimateLabExperiment(q)) continue;
    const canonicalId = `q:${q.id}`;
    if (seen.has(canonicalId)) continue;
    seen.add(canonicalId);
    combined.push({
      canonicalId,
      sourceType: "QUESTION",
      id: q.id,
      experimentNumber: combined.length + 1,
      title: q.title,
      description: q.description,
      inputFormat: q.inputFormat,
      outputFormat: q.outputFormat,
      constraints: q.constraints,
      difficulty: q.difficulty,
      maxMarks: Number(q.maxMarks ?? q.marks ?? 10),
      sampleInput: q.testCases?.[0]?.input ?? null,
    });
  }

  for (const p of problems) {
    if (!isLegitimateLabExperiment(p)) continue;
    const canonicalId = `p:${p.id}`;
    if (seen.has(canonicalId)) continue;
    seen.add(canonicalId);
    combined.push({
      canonicalId,
      sourceType: "PROBLEM",
      id: p.id,
      experimentNumber: combined.length + 1,
      title: p.title,
      description: p.description,
      inputFormat: p.inputFormat ?? null,
      outputFormat: p.outputFormat ?? null,
      constraints: p.constraints ?? null,
      difficulty: p.difficulty,
      maxMarks: Number(p.marks ?? 10),
      sampleInput: p.testCases?.[0]?.input ?? null,
    });
  }

  return combined;
}

export type ExperimentStatus = "COMPLETED" | "UNDER_EVALUATION" | "PENDING" | "NOT_ATTEMPTED";

export interface SyncedExperimentDetail {
  id: string;
  canonicalId: string;
  sourceType: "QUESTION" | "PROBLEM";
  experimentNumber: number;
  title: string;
  difficulty: string;
  status: ExperimentStatus;
  awardedMarks: number;
  maxMarks: number;
  submittedAt: Date | null;
  language: string | null;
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
          faculty: { select: { id: true, fullName: true, employeeId: true, title: true, email: true } },
        },
      },
    },
  });
  if (!studentMaster) return [];

  const [experimentsByAlloc, existingRecs] = await Promise.all([
    Promise.all(
      studentMaster.allocations.map((alloc) =>
        getAssignedExperimentsForSubject(alloc.subjectCode, alloc.subjectName)
      )
    ),
    prisma.laboratoryRecord.findMany({
      where: { labAllocationId: { in: studentMaster.allocations.map((a) => a.id) } },
    }),
  ]);

  const allQuestionIds = Array.from(
    new Set(
      experimentsByAlloc
        .flatMap((list) => list.filter((e) => e.sourceType === "QUESTION").map((e) => e.id))
    )
  );
  const allProblemIds = Array.from(
    new Set(
      experimentsByAlloc
        .flatMap((list) => list.filter((e) => e.sourceType === "PROBLEM").map((e) => e.id))
    )
  );

  const subFilters: any[] = [];
  if (allQuestionIds.length > 0) subFilters.push({ questionId: { in: allQuestionIds } });
  if (allProblemIds.length > 0) subFilters.push({ problemId: { in: allProblemIds } });

  const allSubs =
    subFilters.length > 0
      ? await prisma.submission.findMany({
          where: { userId: user.id, OR: subFilters },
          orderBy: { submittedAt: "desc" },
          select: {
            id: true,
            problemId: true,
            questionId: true,
            status: true,
            score: true,
            language: true,
            submittedAt: true,
          },
        })
      : [];

  const subsByCanonical = new Map<string, typeof allSubs>();
  for (const s of allSubs) {
    const cid = s.questionId ? `q:${s.questionId}` : s.problemId ? `p:${s.problemId}` : null;
    if (!cid) continue;
    const arr = subsByCanonical.get(cid) || [];
    arr.push(s);
    subsByCanonical.set(cid, arr);
  }

  const existingMap = new Map(existingRecs.map((r) => [r.labAllocationId, r]));

  const records = [];
  for (let i = 0; i < studentMaster.allocations.length; i++) {
    const alloc = studentMaster.allocations[i];
    const experiments = experimentsByAlloc[i];

    let completedPrograms = 0;
    let failedPrograms = 0;
    let marksObtained = 0;
    let maxMarks = 0;

    const experimentDetails: SyncedExperimentDetail[] = experiments.map((exp) => {
      maxMarks += exp.maxMarks;
      const subs = subsByCanonical.get(exp.canonicalId) || [];
      const accepted = subs.find((s) => s.status === "ACCEPTED");
      const inFlight = subs.find(
        (s) => s.status === "QUEUED" || s.status === "PROCESSING"
      );

      let status: ExperimentStatus = "NOT_ATTEMPTED";
      let awardedMarks = 0;
      let submittedAt: Date | null = null;
      let language: string | null = null;

      if (accepted) {
        status = "COMPLETED";
        completedPrograms += 1;
        awardedMarks = accepted.score > 0 ? Math.min(exp.maxMarks, accepted.score) : exp.maxMarks;
        marksObtained += awardedMarks;
        submittedAt = accepted.submittedAt;
        language = accepted.language;
      } else if (inFlight) {
        status = "UNDER_EVALUATION";
        submittedAt = inFlight.submittedAt;
        language = inFlight.language;
      } else if (subs.length > 0) {
        status = "PENDING";
        failedPrograms += 1;
        submittedAt = subs[0].submittedAt;
        language = subs[0].language;
      }

      return {
        id: exp.id,
        canonicalId: exp.canonicalId,
        sourceType: exp.sourceType,
        experimentNumber: exp.experimentNumber,
        title: exp.title,
        difficulty: exp.difficulty,
        status,
        awardedMarks,
        maxMarks: exp.maxMarks,
        submittedAt,
        language,
      };
    });

    const totalPrograms = experiments.length;
    const pendingPrograms = Math.max(0, totalPrograms - completedPrograms);
    const { rawPct, displayPct, eligible, isComplete } = evaluateLabRecordEligibility(
      completedPrograms,
      totalPrograms
    );
    const completionPct = Math.round(rawPct);

    const existing = existingMap.get(alloc.id);

    let pdfStatus = existing?.pdfStatus || "NOT_ELIGIBLE";
    if (!eligible) {
      pdfStatus = "NOT_ELIGIBLE";
    } else if (!existing || existing.pdfStatus === "NOT_ELIGIBLE") {
      pdfStatus = "GENERATING";
    } else if (existing.pdfStatus === "READY" && existing.completedPrograms !== completedPrograms) {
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
        completionStatus: isComplete ? "COMPLETED" : "IN_PROGRESS",
        pdfStatus: pdfStatus as any,
      },
      update: {
        totalPrograms,
        completedPrograms,
        pendingPrograms,
        failedPrograms,
        completionPct,
        completionStatus: isComplete ? "COMPLETED" : "IN_PROGRESS",
        pdfStatus: pdfStatus as any,
      },
    });

    if (eligible && (record.pdfStatus === "GENERATING" || !record.storageKey)) {
      enqueueLabRecordPdfGeneration(record.id);
    }

    records.push({
      ...record,
      rawCompletionPct: rawPct,
      displayCompletionPct: displayPct,
      eligibleForPdf: eligible,
      isCompleteRecord: isComplete,
      marksObtained,
      maxMarks,
      experiments: experimentDetails,
      facultyName: alloc.faculty
        ? formatFacultyName(alloc.faculty.title, alloc.faculty.fullName)
        : "Not Available",
      facultyEmail: sanitizeFacultyEmail(alloc.faculty?.email),
      registrationNumber: studentMaster.registrationNumber,
    });
  }

  return records;
}

export function enqueueLabRecordPdfGeneration(recordId: string) {
  if (inflightPdfPromises.has(recordId)) return;
  setImmediate(() => {
    generateLabRecordPdfWithBuffer(recordId).catch((err) => {
      logger.error("[LabRecordPDF] Async generation failed", {
        recordId,
        error: err?.message,
      });
    });
  });
}

function drawPageChrome(
  doc: any,
  regNo: string,
  subjectCode: string,
  labName: string,
  pageNumber: number,
  totalPages: number,
  recordRef: string
) {
  const { width, height } = doc.page;
  const prevBottom = doc.page.margins.bottom;
  const prevX = doc.x;
  const prevY = doc.y;
  // Temporarily allow drawing footer/watermark below the content bottom margin without triggering PDFKit auto-pagination
  doc.page.margins.bottom = 0;
  try {
    // Subtle diagonal watermark
    doc.save();
    doc.opacity(0.05);
    doc.fillColor(THEME.forest);
    doc.fontSize(22);
    for (let y = 160; y < height - 80; y += 230) {
      for (let x = 70; x < width - 70; x += 250) {
        doc.save();
        doc.translate(x, y);
        doc.rotate(-38);
        doc.text(regNo, 0, 0, { lineBreak: false });
        doc.restore();
      }
    }
    doc.restore();

    // Top thin accent bar on content pages (page > 1)
    if (pageNumber > 1) {
      doc.save();
      doc.fillColor(THEME.forest).rect(45, 24, width - 90, 1.5).fill();
      doc.font("Helvetica").fontSize(7.5).fillColor(THEME.muted).text(
        `RGMCET — Dept. of CSE  |  ${subjectCode}: ${labName}`,
        45,
        14,
        { width: width - 90, align: "left", lineBreak: false }
      );
      doc.text(regNo, 45, 14, { width: width - 90, align: "right", lineBreak: false });
      doc.restore();
    }

    // Footer
    doc.save();
    doc.fillColor(THEME.gold).rect(45, height - 42, width - 90, 0.8).fill();
    doc.font("Helvetica").fontSize(7.5).fillColor(THEME.muted).text(
      `RGMCSE Compiler  |  Ref: ${recordRef}  |  ${regNo}  |  Page ${pageNumber} of ${totalPages}`,
      45,
      height - 34,
      { width: width - 90, align: "center", lineBreak: false }
    );
    doc.restore();
  } finally {
    doc.page.margins.bottom = prevBottom;
    doc.x = prevX;
    doc.y = prevY;
  }
}

function extractAlgorithmText(description: string): string {
  const match = description.match(/(?:Algorithm|Procedure|Steps)\s*[:\-]\s*([\s\S]+?)(?:\n\n|$)/i);
  return match ? match[1].trim() : "Standard laboratory implementation as specified in the problem statement.";
}

export async function generateLabRecordPdfWithBuffer(
  recordId: string
): Promise<{ record: any; buffer: Buffer }> {
  const existingPromise = inflightPdfPromises.get(recordId);
  if (existingPromise) {
    return existingPromise;
  }

  const job = _runGenerateLabRecordPdf(recordId).finally(() => {
    inflightPdfPromises.delete(recordId);
  });
  inflightPdfPromises.set(recordId, job);
  return job;
}

export async function generateLabRecordPdf(recordId: string) {
  const { record } = await generateLabRecordPdfWithBuffer(recordId);
  return record;
}

async function _runGenerateLabRecordPdf(recordId: string): Promise<{ record: any; buffer: Buffer }> {
  await ensureStorageDir().catch(() => {});

  const record = await prisma.laboratoryRecord.findUnique({ where: { id: recordId } });
  if (!record) throw new ApiError("Laboratory record not found", 404);
  if (record.totalPrograms === 0) {
    throw new ApiError("Cannot generate record for a laboratory with zero assigned experiments", 400);
  }

  const { eligible, isComplete, displayPct } = evaluateLabRecordEligibility(
    record.completedPrograms,
    record.totalPrograms
  );
  if (!eligible) {
    throw new ApiError(
      "Strictly greater than 70% laboratory completion is required to generate the Laboratory Record PDF",
      400
    );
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

    const experiments = await getAssignedExperimentsForSubject(record.subjectCode, record.subjectName);
    const qIds = experiments.filter((e) => e.sourceType === "QUESTION").map((e) => e.id);
    const pIds = experiments.filter((e) => e.sourceType === "PROBLEM").map((e) => e.id);
    const subOr: any[] = [];
    if (qIds.length > 0) subOr.push({ questionId: { in: qIds } });
    if (pIds.length > 0) subOr.push({ problemId: { in: pIds } });

    const allSubs =
      user && subOr.length > 0
        ? await prisma.submission.findMany({
            where: { userId: user.id, OR: subOr },
            orderBy: { submittedAt: "desc" },
            include: {
              testResults: { orderBy: { id: "asc" }, take: 3 },
            },
          })
        : [];

    const acceptedByCanonical = new Map<string, any>();
    const latestByCanonical = new Map<string, any>();
    for (const s of allSubs) {
      const cid = s.questionId ? `q:${s.questionId}` : s.problemId ? `p:${s.problemId}` : null;
      if (!cid) continue;
      if (!latestByCanonical.has(cid)) latestByCanonical.set(cid, s);
      if (s.status === "ACCEPTED" && !acceptedByCanonical.has(cid)) {
        acceptedByCanonical.set(cid, s);
      }
    }

    const entries = await prisma.labRecordEntry.findMany({
      where: { laboratoryRecordId: record.id },
    });
    const entryByExpNo = new Map<number, any>();
    for (const e of entries) {
      if (e.experimentNo) entryByExpNo.set(e.experimentNo, e);
    }

    const generatedAt = new Date();
    const nextVersion = record.storageKey ? record.recordVersion + 1 : record.recordVersion;
    const recordRef = `RGMCET-${record.subjectCode}-${student.registrationNumber}-V${nextVersion}`;
    const qrPayload = JSON.stringify({
      ref: recordRef,
      recordId: record.id,
      regNo: student.registrationNumber,
      subject: record.subjectCode,
      completionPct: displayPct,
      version: nextVersion,
    });

    const QRCode = loadQRCode();
    const qrDataUrl = await QRCode.toDataURL(qrPayload, { width: 96, margin: 1 });
    const qrBuffer = Buffer.from(qrDataUrl.split(",")[1], "base64");

    const [hasRgmcetLogo, hasCseLogo] = await Promise.all([
      fileExists(RGMCET_LOGO_PATH),
      fileExists(CSE_LOGO_PATH),
    ]);

    const PDFDocument = loadPDFDocument();
    const doc = new PDFDocument({ size: "A4", margin: 45, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));

    let pageNum = 1;
    doc.on("pageAdded", () => {
      pageNum++;
    });

    const facultyName = alloc.faculty
      ? formatFacultyName(alloc.faculty.title, alloc.faculty.fullName)
      : "Not Available";

    // =========================================================================
    // PAGE 1 — COVER PAGE
    // =========================================================================
    doc.save();
    doc.strokeColor(THEME.forest).lineWidth(2).rect(28, 28, doc.page.width - 56, doc.page.height - 76).stroke();
    doc.strokeColor(THEME.gold).lineWidth(0.8).rect(33, 33, doc.page.width - 66, doc.page.height - 86).stroke();
    doc.restore();

    const headerY = 52;
    if (hasRgmcetLogo) {
      doc.image(RGMCET_LOGO_PATH, 52, headerY, { fit: [68, 68] });
    }
    if (hasCseLogo) {
      doc.image(CSE_LOGO_PATH, doc.page.width - 122, headerY, { fit: [70, 68] });
    }

    doc.font("Helvetica-Bold").fontSize(12).fillColor(THEME.forest).text(
      "RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING & TECHNOLOGY",
      125,
      54,
      { width: doc.page.width - 250, align: "center" }
    );
    doc.font("Helvetica").fontSize(8.5).fillColor(THEME.muted).text(
      "(AUTONOMOUS) • NANDYAL - 518501, ANDHRA PRADESH, INDIA",
      125,
      doc.y + 2,
      { width: doc.page.width - 250, align: "center" }
    );
    doc.font("Helvetica-Bold").fontSize(10).fillColor(THEME.charcoal).text(
      "DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING",
      125,
      doc.y + 4,
      { width: doc.page.width - 250, align: "center" }
    );

    doc.moveDown(2.2);
    doc.save();
    doc.fillColor(THEME.forest).rect(75, doc.y, doc.page.width - 150, 34).fill();
    doc.font("Helvetica-Bold").fontSize(14).fillColor(THEME.white).text(
      "LABORATORY RECORD",
      75,
      doc.y + 9,
      { width: doc.page.width - 150, align: "center" }
    );
    doc.restore();

    doc.y += 52;
    doc.font("Helvetica-Bold").fontSize(16).fillColor(THEME.charcoal).text(record.subjectName, 45, doc.y, {
      width: doc.page.width - 90,
      align: "center",
    });
    doc.font("Helvetica-Bold").fontSize(11).fillColor(THEME.gold).text(
      `Subject Code: ${record.subjectCode}  |  Academic Year: ${record.academicYear}`,
      45,
      doc.y + 4,
      { width: doc.page.width - 90, align: "center" }
    );

    doc.moveDown(1.5);
    const cardTop = doc.y;
    doc.save();
    doc.fillColor(THEME.forestLight).roundedRect(55, cardTop, doc.page.width - 110, 225, 6).fill();
    doc.strokeColor(THEME.forest).lineWidth(0.8).roundedRect(55, cardTop, doc.page.width - 110, 225, 6).stroke();
    doc.restore();

    const coverRows: Array<[string, string]> = [
      ["Student Name", student.fullName || "Not Available"],
      ["Registration Number", student.registrationNumber],
      ["Department", student.department || "Computer Science & Engineering"],
      ["Year & Semester", `Year ${student.year} / Semester ${record.semester}`],
      ["Section & Group", `Section ${student.section || "-"} / Group ${student.group}`],
      ["Assigned Faculty", facultyName],
      ["Experiments Completed", `${record.completedPrograms} / ${record.totalPrograms} (${displayPct}%)`],
      ["Record Completeness", isComplete ? "Complete Laboratory Record (100%)" : `Partially Completed Record (${displayPct}%)`],
      ["Record Reference", recordRef],
      ["Generated On", formatIst(generatedAt)],
    ];

    let rowY = cardTop + 14;
    for (const [label, val] of coverRows) {
      doc.font("Helvetica-Bold").fontSize(9.5).fillColor(THEME.forest).text(`${label}:`, 72, rowY, {
        width: 145,
      });
      doc.font("Helvetica").fontSize(9.5).fillColor(THEME.charcoal).text(val, 220, rowY, {
        width: doc.page.width - 375,
      });
      rowY += 20;
    }

    doc.image(qrBuffer, doc.page.width - 155, cardTop + 18, { width: 82 });

    // Signature spaces on Cover Page
    const sigY = doc.page.height - 115;
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor(THEME.charcoal);
    doc.text("__________________________", 70, sigY);
    doc.text("Faculty In-Charge", 85, sigY + 15);
    doc.text("__________________________", doc.page.width - 230, sigY);
    doc.text("Head of Department (CSE)", doc.page.width - 222, sigY + 15);

    // =========================================================================
    // PAGE 2 — BONAFIDE CERTIFICATE
    // =========================================================================
    doc.addPage();
    if (hasRgmcetLogo) doc.image(RGMCET_LOGO_PATH, 52, 46, { fit: [52, 52] });
    if (hasCseLogo) doc.image(CSE_LOGO_PATH, doc.page.width - 106, 46, { fit: [54, 52] });

    doc.font("Helvetica-Bold").fontSize(12).fillColor(THEME.forest).text(
      "RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING & TECHNOLOGY",
      115,
      48,
      { width: doc.page.width - 230, align: "center" }
    );
    doc.font("Helvetica").fontSize(9).fillColor(THEME.muted).text(
      "Department of Computer Science and Engineering",
      115,
      doc.y + 3,
      { width: doc.page.width - 230, align: "center" }
    );

    doc.moveDown(2.5);
    doc.font("Helvetica-Bold").fontSize(15).fillColor(THEME.forest).text("BONAFIDE CERTIFICATE", 45, doc.y, {
      width: doc.page.width - 90,
      align: "center",
      underline: true,
    });

    doc.moveDown(1.8);
    doc.font("Helvetica").fontSize(11).fillColor(THEME.charcoal).text(
      `This is to certify that this is the bonafide laboratory record of work carried out by ` +
        `${student.fullName || student.registrationNumber} (Reg. No: ${student.registrationNumber}), ` +
        `studying in Year ${student.year}, Semester ${record.semester}, Section ${student.section || "-"}, Group ${student.group}, ` +
        `Department of Computer Science and Engineering, in the subject "${record.subjectName}" (${record.subjectCode}) ` +
        `during the Academic Year ${record.academicYear}.`,
      60,
      doc.y,
      { width: doc.page.width - 120, align: "justify", lineGap: 5 }
    );

    doc.moveDown(1.5);
    const certBoxY = doc.y;
    doc.save();
    doc.fillColor(THEME.codeBg).roundedRect(60, certBoxY, doc.page.width - 120, 105, 5).fill();
    doc.strokeColor(THEME.border).roundedRect(60, certBoxY, doc.page.width - 120, 105, 5).stroke();
    doc.restore();

    const approvalLabel =
      record.approvalStatus === "APPROVED"
        ? `Approved (${formatIst(record.approvedAt)})`
        : record.approvalStatus === "CORRECTIONS_REQUESTED"
        ? "Corrections Requested by Faculty"
        : "Pending Faculty Verification";

    doc.font("Helvetica-Bold").fontSize(9.5).fillColor(THEME.forest).text("Academic Record Summary", 75, certBoxY + 12);
    doc.font("Helvetica").fontSize(9.5).fillColor(THEME.charcoal);
    doc.text(`Completed Experiments: ${record.completedPrograms} of ${record.totalPrograms} (${displayPct}%)`, 75, certBoxY + 32);
    doc.text(`Assigned Faculty: ${facultyName}`, 75, certBoxY + 50);
    doc.text(`Verification / Approval Status: ${approvalLabel}`, 75, certBoxY + 68);
    doc.text(`Record Reference: ${recordRef}`, 75, certBoxY + 86);

    const certSigY = doc.page.height - 150;
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor(THEME.charcoal);
    doc.text("_____________________", 60, certSigY);
    doc.text("Faculty In-Charge", 68, certSigY + 16);
    doc.text("_____________________", 230, certSigY);
    doc.text("Head of Department", 236, certSigY + 16);
    doc.text("_____________________", 400, certSigY);
    doc.text("External Examiner", 412, certSigY + 16);

    // =========================================================================
    // PAGE 3 — EXPERIMENT INDEX (page numbers populated after rendering experiments)
    // =========================================================================
    doc.addPage();
    const indexPageIndex = doc.bufferedPageRange().count - 1;
    doc.font("Helvetica-Bold").fontSize(13).fillColor(THEME.forest).text("INDEX OF LABORATORY EXPERIMENTS", 45, 48, {
      width: doc.page.width - 90,
      align: "center",
    });
    doc.moveDown(0.8);

    // Draw index table header
    const idxTableTop = doc.y;
    doc.save();
    doc.fillColor(THEME.forest).rect(45, idxTableTop, doc.page.width - 90, 20).fill();
    doc.font("Helvetica-Bold").fontSize(8).fillColor(THEME.white);
    doc.text("S.No", 49, idxTableTop + 6, { width: 26 });
    doc.text("Exp", 77, idxTableTop + 6, { width: 26 });
    doc.text("Experiment Title", 105, idxTableTop + 6, { width: 175 });
    doc.text("Date", 282, idxTableTop + 6, { width: 80 });
    doc.text("Status", 364, idxTableTop + 6, { width: 65 });
    doc.text("Marks", 431, idxTableTop + 6, { width: 42 });
    doc.text("Pg", 475, idxTableTop + 6, { width: 25 });
    doc.text("Sign", 502, idxTableTop + 6, { width: 45 });
    doc.restore();

    const indexRowPositions: Array<{ expId: string; y: number }> = [];
    let idxY = idxTableTop + 22;
    experiments.forEach((exp, i) => {
      if (idxY > doc.page.height - 70) {
        doc.addPage();
        idxY = 50;
      }
      const accepted = acceptedByCanonical.get(exp.canonicalId);
      const entry = entryByExpNo.get(exp.experimentNumber);
      const statusStr = accepted ? "COMPLETED" : latestByCanonical.has(exp.canonicalId) ? "PENDING" : "NOT ATTEMPTED";
      const awarded = accepted ? (accepted.score > 0 ? Math.min(exp.maxMarks, accepted.score) : exp.maxMarks) : 0;
      const dateStr = accepted ? accepted.submittedAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "—";

      doc.save();
      if (i % 2 === 1) {
        doc.fillColor(THEME.codeBg).rect(45, idxY - 2, doc.page.width - 90, 20).fill();
      }
      doc.font("Helvetica").fontSize(7.5).fillColor(THEME.charcoal);
      doc.text(String(i + 1), 49, idxY + 2, { width: 26 });
      doc.text(`#${exp.experimentNumber}`, 77, idxY + 2, { width: 26 });
      doc.text(exp.title.slice(0, 44), 105, idxY + 2, { width: 175 });
      doc.text(dateStr, 282, idxY + 2, { width: 80 });
      doc.fillColor(accepted ? THEME.greenText : THEME.amber).text(statusStr, 364, idxY + 2, { width: 65 });
      doc.fillColor(THEME.charcoal).text(`${accepted ? awarded : "—"}/${exp.maxMarks}`, 431, idxY + 2, { width: 42 });
      doc.text("—", 475, idxY + 2, { width: 25 });
      doc.text(entry?.facultyRemarks ? "Reviewed" : "______", 502, idxY + 2, { width: 45 });
      doc.restore();

      if (doc.bufferedPageRange().count - 1 === indexPageIndex) {
        indexRowPositions.push({ expId: exp.canonicalId, y: idxY + 2 });
      }
      idxY += 20;
    });

    // =========================================================================
    // COMPLETED EXPERIMENT PAGES
    // =========================================================================
    const completedExperiments = experiments.filter((e) => acceptedByCanonical.has(e.canonicalId));
    const pendingExperiments = experiments.filter((e) => !acceptedByCanonical.has(e.canonicalId));
    const experimentStartPages = new Map<string, number>();

    for (const exp of completedExperiments) {
      const sub = acceptedByCanonical.get(exp.canonicalId);
      const entry = entryByExpNo.get(exp.experimentNumber);
      doc.addPage();
      const startPageNo = doc.bufferedPageRange().count;
      experimentStartPages.set(exp.canonicalId, startPageNo);

      doc.font("Helvetica-Bold").fontSize(12).fillColor(THEME.forest).text(
        `Experiment ${exp.experimentNumber}: ${exp.title}`,
        45,
        46,
        { width: doc.page.width - 90 }
      );
      const awarded = sub.score > 0 ? Math.min(exp.maxMarks, sub.score) : exp.maxMarks;
      doc.font("Helvetica").fontSize(8.5).fillColor(THEME.muted).text(
        `Language: ${sub.language}  |  Result: ACCEPTED  |  Awarded Marks: ${awarded}/${exp.maxMarks}  |  Submitted: ${formatIst(sub.submittedAt)}`,
        45,
        doc.y + 3,
        { width: doc.page.width - 90 }
      );
      doc.moveDown(0.6);

      // Aim & Problem Statement
      doc.font("Helvetica-Bold").fontSize(9.5).fillColor(THEME.forest).text("Aim & Problem Statement:");
      doc.font("Helvetica").fontSize(8.8).fillColor(THEME.charcoal).text(
        entry?.aim || exp.description || "Not Available",
        { width: doc.page.width - 90 }
      );
      doc.moveDown(0.4);

      doc.font("Helvetica-Bold").fontSize(9.5).fillColor(THEME.forest).text("Algorithm / Procedure:");
      doc.font("Helvetica").fontSize(8.5).fillColor(THEME.charcoal).text(
        entry?.algorithm || extractAlgorithmText(exp.description || ""),
        { width: doc.page.width - 90 }
      );
      doc.moveDown(0.5);

      // Student's Actual Submitted Source Code
      doc.font("Helvetica-Bold").fontSize(9.5).fillColor(THEME.forest).text("Student Submitted Source Code:");
      doc.moveDown(0.2);
      doc.font("Courier").fontSize(7.8).fillColor(THEME.charcoal).text(sub.code || "// No source code recorded", {
        width: doc.page.width - 90,
      });
      doc.font("Helvetica").moveDown(0.5);

      // Recorded Input & Output (public sample only, never hidden test cases)
      const recordedInput = entry?.sampleInput || exp.sampleInput || "(No standard input required)";
      const recordedOutput =
        entry?.actualOutput ||
        sub.testResults?.find((tr: any) => tr.output)?.output ||
        "All assigned test cases passed.";
      doc.font("Helvetica-Bold").fontSize(9.5).fillColor(THEME.forest).text("Recorded Input & Output:");
      doc.font("Courier").fontSize(8).fillColor(THEME.charcoal).text(`Input:\n${recordedInput}\n\nOutput:\n${recordedOutput}`, {
        width: doc.page.width - 90,
      });
      doc.font("Helvetica").moveDown(0.5);

      // Test-case Evaluation Summary & Faculty Remarks
      doc.font("Helvetica-Bold").fontSize(9.5).fillColor(THEME.forest).text("Evaluation Summary & Faculty Remarks:");
      doc.font("Helvetica").fontSize(8.5).fillColor(THEME.charcoal).text(
        `Result: ACCEPTED (${sub.passedTestCases}/${sub.totalTestCases} test cases passed)  |  Execution Time: ${sub.executionTime ?? "N/A"} ms  |  Awarded Marks: ${awarded}/${exp.maxMarks}`
      );
      doc.text(`Faculty Remarks: ${entry?.facultyRemarks || "Not yet reviewed by faculty"}`);
    }

    // =========================================================================
    // FINAL PAGES — PENDING EXPERIMENTS (only when < 100%)
    // =========================================================================
    if (pendingExperiments.length > 0) {
      doc.addPage();
      const pendingPageNo = doc.bufferedPageRange().count;

      doc.save();
      doc.fillColor(THEME.amberBg).roundedRect(45, 46, doc.page.width - 90, 34, 4).fill();
      doc.font("Helvetica-Bold").fontSize(10.5).fillColor(THEME.amber).text(
        `PARTIALLY COMPLETED RECORD (${displayPct}%) — PENDING EXPERIMENTS`,
        55,
        57,
        { width: doc.page.width - 110, align: "center" }
      );
      doc.restore();

      doc.y = 92;
      pendingExperiments.forEach((exp, idx) => {
        experimentStartPages.set(exp.canonicalId, pendingPageNo);
        const latest = latestByCanonical.get(exp.canonicalId);
        const statusStr = latest ? `PENDING (${latest.status})` : "NOT ATTEMPTED";
        const reason = latest
          ? `Last attempt ended with ${latest.status}; accepted submission required.`
          : "No accepted submission recorded yet.";

        doc.font("Helvetica-Bold").fontSize(9).fillColor(THEME.charcoal).text(
          `${idx + 1}. [Exp #${exp.experimentNumber}] ${exp.title}`,
          45,
          doc.y
        );
        doc.font("Helvetica").fontSize(8.2).fillColor(THEME.muted).text(
          `   Status: ${statusStr}  |  Max Marks: ${exp.maxMarks}  |  Reason: ${reason}`
        );
        doc.moveDown(0.35);
      });
    }

    // Populate actual page numbers into the Index page
    if (indexRowPositions.length > 0) {
      doc.switchToPage(indexPageIndex);
      for (const row of indexRowPositions) {
        const pg = experimentStartPages.get(row.expId);
        if (pg) {
          doc.save();
          doc.fillColor(THEME.white).rect(474, row.y - 1, 26, 12).fill();
          doc.font("Helvetica-Bold").fontSize(7.5).fillColor(THEME.forest).text(String(pg), 475, row.y, {
            width: 25,
          });
          doc.restore();
        }
      }
    }

    // Draw watermark, header, and footer across all buffered pages in a single safe pass
    const pageRange = doc.bufferedPageRange();
    for (let i = pageRange.start; i < pageRange.start + pageRange.count; i++) {
      doc.switchToPage(i);
      drawPageChrome(
        doc,
        student.registrationNumber,
        record.subjectCode,
        record.subjectName,
        i - pageRange.start + 1,
        pageRange.count,
        recordRef
      );
    }

    const pdfBuffer: Buffer = await new Promise((resolve, reject) => {
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);
      doc.end();
    });

    const checksumSha256 = crypto.createHash("sha256").update(pdfBuffer).digest("hex");
    const filename = `RGMCET_${student.registrationNumber}_${record.subjectCode}_v${nextVersion}.pdf`;
    const filePath = path.join(STORAGE_DIR, filename);
    try {
      await ensureStorageDir();
      await fs.writeFile(filePath, pdfBuffer);
    } catch (diskErr: any) {
      logger.warn("[LabRecordPDF] Ephemeral disk write skipped; streaming buffer directly", {
        recordId,
        error: diskErr?.message,
      });
    }

    const updatedRecord = await prisma.laboratoryRecord.update({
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
    return { record: updatedRecord, buffer: pdfBuffer };
  } catch (err: any) {
    await prisma.laboratoryRecord.update({
      where: { id: recordId },
      data: { pdfStatus: "FAILED", lastError: err?.message || "PDF generation failed" },
    });
    throw err;
  }
}

export async function getAuthorizedLabRecordPdf(recordId: string, userId: string, role: string) {
  let record = await prisma.laboratoryRecord.findUnique({ where: { id: recordId } });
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
  } else if (upperRole !== "ADMIN" && upperRole !== "SUPER_ADMIN") {
    throw new ApiError("Forbidden", 403);
  }

  // Recalculate latest completion & eligibility from authoritative DB records
  if (student?.registrationNumber) {
    const ownerUser = await prisma.user.findUnique({
      where: { registrationNumber: student.registrationNumber },
      select: { id: true },
    });
    if (ownerUser) {
      await syncStudentLabCompletions(ownerUser.id);
      const refreshed = await prisma.laboratoryRecord.findUnique({ where: { id: recordId } });
      if (refreshed) record = refreshed;
    }
  }

  const { eligible } = evaluateLabRecordEligibility(record.completedPrograms, record.totalPrograms);
  if (!eligible) {
    throw new ApiError(
      "Strictly greater than 70% laboratory completion is required before downloading the Laboratory Record PDF",
      403
    );
  }

  const downloadName = `RGMCET_${student?.registrationNumber || "STUDENT"}_${record.subjectCode}_Lab_Record.pdf`;

  const filePath = record.storageKey ? path.join(STORAGE_DIR, record.storageKey) : null;
  if (filePath && record.pdfStatus === "READY" && (await fileExists(filePath))) {
    const buffer = await fs.readFile(filePath);
    return { buffer, downloadName, record };
  }

  // Generate dynamically (deduplicated) and stream directly without relying on ephemeral disk
  const generated = await generateLabRecordPdfWithBuffer(record.id);
  return { buffer: generated.buffer, downloadName, record: generated.record };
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
        faculty: { select: { fullName: true, employeeId: true, title: true } },
      },
    }),
    getAssignedExperimentsForSubject("ML", "Machine Learning Lab").then((p) => p.length),
    getAssignedExperimentsForSubject("CNS", "Cryptography and Network Security Lab").then((p) => p.length),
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
      facultyName: a.faculty ? formatFacultyName(a.faculty.title, a.faculty.fullName) : "Not Available",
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

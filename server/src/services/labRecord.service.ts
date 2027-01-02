import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { logger } from "../lib/logger";
import { formatFacultyName } from "../utils/formatters";
import { isLegitimateLabExperiment } from "./labProgramLibrary.service";
import {
  INSTITUTIONAL_PALETTE,
  LAB_RECORD_TEMPLATE_VERSION,
  buildInstitutionalLabFilename,
  computeInstitutionalAverageMarks,
  drawInstitutionalFooter,
  drawInstitutionalHeader,
  drawRegistrationWatermark,
  drawSimplePageBorder,
  formatIstDateDDMMYYYY,
  formatYearAndSemester,
  renderInstitutionalCertificatePage,
  resolveAndRegisterTimesFonts,
  safeContentDispositionFilename,
} from "./labRecordTemplate";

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
const FONTS_DIR = path.resolve(__dirname, "../../assets/fonts");
const RGMCET_LOGO_PATH = path.join(BRANDING_DIR, "rgmcet-logo.jpg");
const CSE_LOGO_PATH = path.join(BRANDING_DIR, "cse-logo.png");
const FONT_PATHS = {
  playfairBold: path.join(FONTS_DIR, "PlayfairDisplay-Bold.ttf"),
  libreBaskervilleBold: path.join(FONTS_DIR, "LibreBaskerville-Bold.ttf"),
  sourceSerifRegular: path.join(FONTS_DIR, "SourceSerif4-Regular.ttf"),
  sourceSerifBold: path.join(FONTS_DIR, "SourceSerif4-Bold.ttf"),
  sourceSerifItalic: path.join(FONTS_DIR, "SourceSerif4-Italic.ttf"),
};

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

export function buildLabRecordFilenames(
  registrationNumber: string,
  fullName: string,
  subjectName?: string | null
) {
  const reg =
    (registrationNumber || "STUDENT")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "") || "STUDENT";
  const recordFilename = subjectName
    ? buildInstitutionalLabFilename(reg, subjectName)
    : `${reg}_Laboratory_Lab.pdf`;
  const certificateFilename = subjectName
    ? buildInstitutionalLabFilename(reg, subjectName).replace(/\.pdf$/i, "_Certificate.pdf")
    : `${reg}_Laboratory_Certificate.pdf`;
  void fullName;
  return {
    recordFilename: safeContentDispositionFilename(recordFilename),
    certificateFilename: safeContentDispositionFilename(certificateFilename),
  };
}

function stripMarkdownToPlain(input: string): string {
  if (!input) return "";
  return input
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```[a-zA-Z0-9_-]*\n?/g, "").replace(/```/g, ""))
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const CERT_PALETTE = {
  maroon: "#750D29",
  gold: "#B68D40",
  ivory: "#FFFCF3",
  tableBg: "#FAF6EA",
  ink: "#1F2937",
  muted: "#4B5563",
};

interface Template4CertificateInput {
  studentName: string;
  registrationNumber: string;
  department: string;
  year: number;
  semester: number;
  section: string | null;
  group: string;
  subjectCode: string;
  subjectName: string;
  academicYear: string;
  completedPrograms: number;
  totalPrograms: number;
  completionPct: number;
}

interface CertFonts {
  heading: string;
  studentName: string;
  body: string;
  bodyBold: string;
  bodyItalic: string;
}

function registerCertificateFonts(doc: any, available: Record<keyof typeof FONT_PATHS, boolean>): CertFonts {
  const fonts: CertFonts = {
    heading: "Times-Bold",
    studentName: "Times-Bold",
    body: "Times-Roman",
    bodyBold: "Times-Bold",
    bodyItalic: "Times-Italic",
  };
  try {
    if (available.playfairBold) {
      doc.registerFont("PlayfairBold", FONT_PATHS.playfairBold);
      fonts.heading = "PlayfairBold";
    }
    if (available.libreBaskervilleBold) {
      doc.registerFont("LibreBaskervilleBold", FONT_PATHS.libreBaskervilleBold);
      fonts.studentName = "LibreBaskervilleBold";
    }
    if (available.sourceSerifRegular) {
      doc.registerFont("SourceSerif", FONT_PATHS.sourceSerifRegular);
      fonts.body = "SourceSerif";
    }
    if (available.sourceSerifBold) {
      doc.registerFont("SourceSerifBold", FONT_PATHS.sourceSerifBold);
      fonts.bodyBold = "SourceSerifBold";
    }
    if (available.sourceSerifItalic) {
      doc.registerFont("SourceSerifItalic", FONT_PATHS.sourceSerifItalic);
      fonts.bodyItalic = "SourceSerifItalic";
    }
  } catch (err: any) {
    logger.warn("[LabRecordPDF] Font registration fallback to Times", { error: err?.message });
  }
  return fonts;
}

function drawGoldenLaurel(doc: any, cx: number, cy: number, direction: 1 | -1) {
  doc.save();
  doc.strokeColor(CERT_PALETTE.gold).fillColor(CERT_PALETTE.gold).lineWidth(1.1);
  doc
    .moveTo(cx, cy + 16)
    .bezierCurveTo(cx + direction * 12, cy + 6, cx + direction * 14, cy - 6, cx + direction * 4, cy - 18)
    .stroke();
  const leafPts: Array<[number, number, number]> = [
    [cx + direction * 4, cy + 10, direction * -25],
    [cx + direction * 9, cy + 3, direction * -30],
    [cx + direction * 10, cy - 5, direction * -20],
    [cx + direction * 7, cy - 13, direction * -10],
  ];
  for (const [lx, ly, angle] of leafPts) {
    doc.save();
    doc.translate(lx, ly);
    doc.rotate(angle);
    doc.ellipse(0, 0, 5.2, 2.1).fill();
    doc.restore();
  }
  doc.restore();
}

function drawCornerOrnament(doc: any, x: number, y: number, dx: 1 | -1, dy: 1 | -1) {
  doc.save();
  doc.strokeColor(CERT_PALETTE.gold).fillColor(CERT_PALETTE.gold).lineWidth(1);
  doc.moveTo(x, y + dy * 14).lineTo(x, y).lineTo(x + dx * 14, y).stroke();
  doc.circle(x + dx * 5, y + dy * 5, 2.2).fill();
  doc.restore();
}

/**
 * Canonical A4 Portrait (210 x 297 mm) Classic University Certificate Renderer.
 * Used identically for both Page 1 of the Laboratory Record PDF and the
 * standalone 1-page Certificate PDF.
 */
function renderTemplate4CertificatePage(
  doc: any,
  cert: Template4CertificateInput,
  qrBuffer: Buffer,
  hasRgmcetLogo: boolean,
  hasCseLogo: boolean,
  fonts: CertFonts
) {
  const { width, height } = doc.page; // A4 portrait: 595.28 x 841.89
  const prevBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;

  try {
    // Ivory background (#FFFCF3)
    doc.save();
    doc.fillColor(CERT_PALETTE.ivory).rect(0, 0, width, height).fill();

    // Maroon & Antique Gold Double Borders
    doc.strokeColor(CERT_PALETTE.maroon).lineWidth(2.6).rect(22, 22, width - 44, height - 44).stroke();
    doc.strokeColor(CERT_PALETTE.gold).lineWidth(1.2).rect(29, 29, width - 58, height - 58).stroke();
    doc.strokeColor(CERT_PALETTE.maroon).lineWidth(0.5).rect(33, 33, width - 66, height - 66).stroke();
    doc.restore();

    // Gold corner ornaments inside border
    drawCornerOrnament(doc, 38, 38, 1, 1);
    drawCornerOrnament(doc, width - 38, 38, -1, 1);
    drawCornerOrnament(doc, 38, height - 38, 1, -1);
    drawCornerOrnament(doc, width - 38, height - 38, -1, -1);

    // Original Institutional Logos (top-left RGMCET, top-right CSE)
    if (hasRgmcetLogo) {
      doc.image(RGMCET_LOGO_PATH, 48, 48, { fit: [60, 60] });
    }
    if (hasCseLogo) {
      doc.image(CSE_LOGO_PATH, width - 110, 48, { fit: [62, 60] });
    }

    // Centered University & Department Header
    doc.font(fonts.bodyBold).fontSize(11).fillColor(CERT_PALETTE.maroon).text(
      "RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING & TECHNOLOGY",
      116,
      50,
      { width: width - 232, align: "center" }
    );
    doc.font(fonts.body).fontSize(8).fillColor(CERT_PALETTE.muted).text(
      "(AUTONOMOUS)  •  NANDYAL - 518501, ANDHRA PRADESH, INDIA",
      116,
      doc.y + 3,
      { width: width - 232, align: "center" }
    );
    doc.font(fonts.bodyBold).fontSize(9.2).fillColor(CERT_PALETTE.ink).text(
      "DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING",
      116,
      doc.y + 3,
      { width: width - 232, align: "center" }
    );

    // Decorative Gold Rule with center diamond
    const ruleY = 128;
    doc.save();
    doc.strokeColor(CERT_PALETTE.gold).lineWidth(1.1).moveTo(75, ruleY).lineTo(width - 75, ruleY).stroke();
    doc.fillColor(CERT_PALETTE.gold);
    doc.polygon([width / 2, ruleY - 4], [width / 2 + 5, ruleY], [width / 2, ruleY + 4], [width / 2 - 5, ruleY]).fill();
    doc.restore();

    // Playfair Display Bold Heading & Subtitle
    doc.font(fonts.heading).fontSize(24).fillColor(CERT_PALETTE.maroon).text(
      "BONAFIDE CERTIFICATE",
      48,
      144,
      { width: width - 96, align: "center" }
    );
    doc.font(fonts.bodyBold).fontSize(10.5).fillColor(CERT_PALETTE.gold).text(
      "LABORATORY RECORD",
      48,
      180,
      { width: width - 96, align: "center", characterSpacing: 2.2 }
    );

    // Italic Serif Certification Statement
    doc.font(fonts.bodyItalic).fontSize(11.2).fillColor(CERT_PALETTE.ink).text(
      "This is to certify that this is the bonafide laboratory record of practical work carried out by",
      60,
      212,
      { width: width - 120, align: "center" }
    );

    // Student Full Name (Libre Baskerville Bold) prominently between golden laurel decorations
    const displayName = (cert.studentName || cert.registrationNumber).trim();
    const nameBoxX = 118;
    const nameBoxW = width - 236;
    doc.font(fonts.studentName).fontSize(16.5);
    const nameH = doc.heightOfString(displayName, { width: nameBoxW, align: "center" });
    const nameY = 246;
    const nameCenterY = nameY + nameH / 2;

    drawGoldenLaurel(doc, 92, nameCenterY, -1);
    drawGoldenLaurel(doc, width - 92, nameCenterY, 1);

    doc.font(fonts.studentName).fontSize(16.5).fillColor(CERT_PALETTE.maroon).text(
      displayName,
      nameBoxX,
      nameY,
      { width: nameBoxW, align: "center" }
    );

    // Two-column aligned dynamic student information table with measured row heights
    const tableX = 62;
    const tableW = width - 124;
    const labelX = tableX + 16;
    const labelW = 148;
    const colonX = labelX + labelW + 4;
    const valueX = colonX + 14;
    const valueW = tableX + tableW - valueX - 14;

    const rows: Array<[string, string]> = [
      ["Registration Number", cert.registrationNumber],
      ["Department", cert.department || "Computer Science and Engineering"],
      ["Year & Semester", `Year ${cert.year} / Semester ${cert.semester}`],
      ["Section & Group", `Section ${cert.section || "-"} / Group ${cert.group}`],
      ["Laboratory Subject", `${cert.subjectName} (${cert.subjectCode})`],
      ["Academic Year", cert.academicYear],
      ["Experiments Completed", `${cert.completedPrograms} / ${cert.totalPrograms} (${cert.completionPct}%)`],
    ];

    const rowHeights: number[] = rows.map(([lbl, val]) => {
      doc.font(fonts.bodyBold).fontSize(10);
      const lH = doc.heightOfString(lbl, { width: labelW });
      doc.font(fonts.body).fontSize(10);
      const vH = doc.heightOfString(val, { width: valueW });
      return Math.max(24, Math.ceil(Math.max(lH, vH)) + 10);
    });

    const tableTop = Math.max(308, nameY + nameH + 26);
    const totalTableH = rowHeights.reduce((a, b) => a + b, 0) + 16;

    doc.save();
    doc.fillColor(CERT_PALETTE.tableBg).roundedRect(tableX, tableTop, tableW, totalTableH, 6).fill();
    doc.strokeColor(CERT_PALETTE.gold).lineWidth(0.9).roundedRect(tableX, tableTop, tableW, totalTableH, 6).stroke();
    doc.restore();

    let curY = tableTop + 10;
    rows.forEach(([lbl, val], idx) => {
      const rH = rowHeights[idx];
      if (idx > 0) {
        doc.save();
        doc.strokeColor("#E5DEC9").lineWidth(0.5).moveTo(tableX + 12, curY - 4).lineTo(tableX + tableW - 12, curY - 4).stroke();
        doc.restore();
      }
      doc.font(fonts.bodyBold).fontSize(10).fillColor(CERT_PALETTE.maroon).text(lbl, labelX, curY, {
        width: labelW,
      });
      doc.font(fonts.bodyBold).fontSize(10).fillColor(CERT_PALETTE.maroon).text(":", colonX, curY, {
        width: 10,
        lineBreak: false,
      });
      doc.font(fonts.body).fontSize(10).fillColor(CERT_PALETTE.ink).text(val, valueX, curY, {
        width: valueW,
      });
      curY += rH;
    });

    // Three Equally Spaced Signature Lines
    const sigY = height - 208;
    const sigLabels = ["Faculty In-Charge", "Head of Department", "External Examiner"];
    const sigBoxW = 140;
    const marginX = 52;
    const usableW = width - marginX * 2;
    const step = (usableW - sigBoxW) / 2;

    doc.save();
    doc.strokeColor(CERT_PALETTE.ink).lineWidth(0.8);
    sigLabels.forEach((label, idx) => {
      const sx = marginX + idx * step;
      doc.moveTo(sx, sigY).lineTo(sx + sigBoxW, sigY).stroke();
      doc.font(fonts.bodyBold).fontSize(9.5).fillColor(CERT_PALETTE.ink).text(
        label,
        sx,
        sigY + 7,
        { width: sigBoxW, align: "center", lineBreak: false }
      );
    });
    doc.restore();

    // Bottom-Center QR Code + "Scan Certificate" label
    const qrSize = 76;
    const qrX = (width - qrSize) / 2;
    const qrY = height - 144;
    doc.save();
    doc.fillColor("#FFFFFF").rect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8).fill();
    doc.strokeColor(CERT_PALETTE.gold).lineWidth(0.8).rect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8).stroke();
    doc.restore();
    doc.image(qrBuffer, qrX, qrY, { width: qrSize });
    doc.font(fonts.body).fontSize(8.2).fillColor(CERT_PALETTE.muted).text(
      "Scan Certificate",
      qrX - 18,
      qrY + qrSize + 6,
      { width: qrSize + 36, align: "center", lineBreak: false }
    );
  } finally {
    doc.page.margins.bottom = prevBottom;
  }
}

/**
 * Pure eligibility evaluator: final record download requires all required experiments
 * to be completed and approved by the assigned faculty. Preview is allowed once >= 1
 * experiment is completed.
 */
export function evaluateLabRecordEligibility(
  completedPrograms: number,
  totalPrograms: number,
  approvalStatus?: string
) {
  const safeTotal = Math.max(0, Number(totalPrograms) || 0);
  const safeCompleted = Math.min(safeTotal, Math.max(0, Number(completedPrograms) || 0));
  const rawPct = safeTotal > 0 ? (safeCompleted / safeTotal) * 100 : 0;
  const isComplete = safeTotal > 0 && safeCompleted === safeTotal;
  const isApproved = approvalStatus ? approvalStatus === "APPROVED" : true;
  const canPreview = safeTotal > 0 && safeCompleted > 0;
  const eligible = isComplete && isApproved;
  const displayPct = Math.round(rawPct * 10) / 10;
  return { rawPct, displayPct, canPreview, eligible, isComplete, isApproved };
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
  sampleOutput?: string | null;
  supportedLanguages?: string[];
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
      sampleOutput: q.testCases?.[0]?.expectedOutput ?? null,
      supportedLanguages: q.supportedLanguages || ["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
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
      sampleOutput: p.testCases?.[0]?.expectedOutput ?? null,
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

  const { canPreview, isComplete, displayPct } = evaluateLabRecordEligibility(
    record.completedPrograms,
    record.totalPrograms,
    record.approvalStatus
  );
  if (!canPreview) {
    throw new ApiError(
      "Complete at least one laboratory experiment before generating a preview or record PDF",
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

    // Strictly isolate PDF experiments to this student's assigned faculty + section session questions
    // when session-scoped LabQuestion assignments exist; otherwise fall back to legacy subject list.
    let experiments = await getAssignedExperimentsForSubject(record.subjectCode, record.subjectName);
    if (alloc.faculty) {
      const facProfile = await prisma.facultyProfile.findFirst({
        where: {
          OR: [
            ...(alloc.faculty.email ? [{ user: { email: { equals: alloc.faculty.email, mode: "insensitive" as const } } }] : []),
            ...(alloc.faculty.employeeId ? [{ employeeId: { equals: alloc.faculty.employeeId, mode: "insensitive" as const } }] : []),
          ],
        },
        select: { id: true },
      });
      if (facProfile) {
        const scopedRows = await prisma.labQuestion.findMany({
          where: {
            isPublished: true,
            labSchedule: {
              facultyId: facProfile.id,
              subject: { code: { equals: record.subjectCode, mode: "insensitive" } },
              ...(alloc.section ? { section: { code: { equals: alloc.section, mode: "insensitive" } } } : {}),
              isSuperseded: false,
            },
          },
          orderBy: [{ labSchedule: { scheduledStartAt: "asc" } }, { orderIndex: "asc" }],
          include: {
            question: {
              include: {
                testCases: {
                  where: { isHidden: false },
                  orderBy: { orderIndex: "asc" },
                  take: 1,
                },
              },
            },
          },
        });
        if (scopedRows.length > 0) {
          const seenQ = new Set<string>();
          experiments = scopedRows
            .filter((r) => {
              if (seenQ.has(r.questionId)) return false;
              seenQ.add(r.questionId);
              return true;
            })
            .map((r, idx) => ({
              canonicalId: `q:${r.questionId}`,
              sourceType: "QUESTION" as const,
              id: r.questionId,
              experimentNumber: idx + 1,
              title: r.question.title,
              description: r.question.description,
              inputFormat: r.question.inputFormat || null,
              outputFormat: r.question.outputFormat || null,
              constraints: r.question.constraints || null,
              difficulty: r.question.difficulty || "MEDIUM",
              maxMarks: r.marks > 0 ? r.marks : Number(r.question.maxMarks ?? r.question.marks ?? 20),
              sampleInput: r.question.testCases[0]?.input ?? null,
              sampleOutput: r.question.testCases[0]?.expectedOutput ?? null,
              supportedLanguages: r.question.supportedLanguages,
            }));
        }
      }
    }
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
    const verificationId = crypto.randomBytes(16).toString("hex");
    const publicBaseUrl = (
      process.env.PUBLIC_APP_URL || "https://compiler-production-91fef1f5.up.railway.app"
    ).replace(/\/+$/, "");
    const verificationUrl = `${publicBaseUrl}/verify/certificate/${verificationId}`;

    const QRCode = loadQRCode();
    const qrBuffer: Buffer = await QRCode.toBuffer(verificationUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#000000", light: "#FFFFFF" },
    });

    const [hasRgmcetLogo, hasCseLogo] = await Promise.all([
      fileExists(RGMCET_LOGO_PATH),
      fileExists(CSE_LOGO_PATH),
    ]);
    const logoOpts = {
      rgmcetLogoPath: hasRgmcetLogo ? RGMCET_LOGO_PATH : null,
      cseLogoPath: hasCseLogo ? CSE_LOGO_PATH : null,
    };

    const facultyName = alloc.faculty
      ? formatFacultyName(alloc.faculty.title, alloc.faculty.fullName)
      : "Not Available";

    // Build canonical 1-page standalone certificate PDF snapshot
    const PDFDocument = loadPDFDocument();
    const standaloneCertDoc = new PDFDocument({ size: "A4", layout: "portrait", margin: 36 });
    const standaloneTimesFonts = await resolveAndRegisterTimesFonts(standaloneCertDoc);
    if (!standaloneTimesFonts.embedded) {
      logger.warn("[LabRecordPDF] Licensed Times New Roman TTF assets missing; using PDF base-14 Times family", {
        missingAssets: standaloneTimesFonts.missingAssets,
        fontsDir: FONTS_DIR,
      });
    }
    const certChunks: Buffer[] = [];
    standaloneCertDoc.on("data", (c: Buffer) => certChunks.push(c));
    renderInstitutionalCertificatePage(standaloneCertDoc, standaloneTimesFonts, {
      studentName: student.fullName || student.registrationNumber,
      registrationNumber: student.registrationNumber,
      year: student.year,
      semester: record.semester,
      subjectName: record.subjectName,
      academicYear: record.academicYear,
      isComplete,
      ...logoOpts,
    });
    const standaloneCertBuffer: Buffer = await new Promise((resolve, reject) => {
      standaloneCertDoc.on("end", () => resolve(Buffer.concat(certChunks)));
      standaloneCertDoc.on("error", reject);
      standaloneCertDoc.end();
    });

    // =========================================================================
    // FULL PREMIUM INSTITUTIONAL LABORATORY RECORD PDF (A4 PORTRAIT, WHITE BG)
    // - Page 1: Premium Institutional Laboratory Certificate (no watermark)
    // - Page 2+: Automatic 6-Column Experiment Index + Automatic Average Marks
    // - Remaining pages: Individual Experiment Records (Aim, Approach, Code, Output, Verified Status)
    // =========================================================================
    const doc = new PDFDocument({ size: "A4", layout: "portrait", margin: 36, bufferPages: true });
    const fonts = await resolveAndRegisterTimesFonts(doc);
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));

    // PAGE 1 — PREMIUM INSTITUTIONAL CERTIFICATE (NO WATERMARK)
    renderInstitutionalCertificatePage(doc, fonts, {
      studentName: student.fullName || student.registrationNumber,
      registrationNumber: student.registrationNumber,
      year: student.year,
      semester: record.semester,
      subjectName: record.subjectName,
      academicYear: record.academicYear,
      isComplete,
      ...logoOpts,
    });

    // Prepare experiment rows in official laboratory order (no duplicates)
    const expRows = experiments.map((exp, i) => {
      const accepted = acceptedByCanonical.get(exp.canonicalId) || null;
      const latest = latestByCanonical.get(exp.canonicalId) || null;
      const entry = entryByExpNo.get(exp.experimentNumber) || null;
      const isApproved =
        Boolean(accepted && accepted.facultyReviewStatus === "APPROVED") ||
        Boolean(entry?.approvalStatus === "APPROVED");
      const rawPublishedMarks =
        accepted?.facultyAwardedMarks !== null && accepted?.facultyAwardedMarks !== undefined
          ? Number(accepted.facultyAwardedMarks)
          : null;
      // Display ONLY faculty-published marks on APPROVED experiments (genuine 0 preserved!)
      const publishedMarks = isApproved && rawPublishedMarks !== null && Number.isFinite(rawPublishedMarks)
        ? rawPublishedMarks
        : null;
      const maxMarks = Number(exp.maxMarks || 20);
      const dateStr = accepted ? formatIstDateDDMMYYYY(accepted.submittedAt) : "";
      return {
        sNo: i + 1,
        exp,
        accepted,
        latest,
        entry,
        isApproved,
        publishedMarks,
        maxMarks,
        dateStr,
        statusLabel: isApproved ? "Approved" : "Not Approved",
      };
    });

    const avgSummary = computeInstitutionalAverageMarks(
      expRows.map((r) => ({
        approved: r.isApproved,
        publishedMarks: r.publishedMarks,
        maxMarks: r.maxMarks,
      })),
      20
    );

    // PAGE 2+ — AUTOMATIC 6-COLUMN EXPERIMENT INDEX
    // Exact columns: S.No. | Date of Experiment | Name of Experiment | Page No. | Marks | Status
    const IDX_LEFT = 38;
    const IDX_TOTAL_W = doc.page.width - IDX_LEFT * 2; // ~519 pt
    const COL = {
      sno: { x: IDX_LEFT, w: 36 },
      date: { x: IDX_LEFT + 36, w: 72 },
      name: { x: IDX_LEFT + 108, w: 215 },
      page: { x: IDX_LEFT + 323, w: 50 },
      marks: { x: IDX_LEFT + 373, w: 62 },
      status: { x: IDX_LEFT + 435, w: IDX_TOTAL_W - 435 }, // 84 pt
    };

    const drawIndexTableHeader = (y: number) => {
      doc.save();
      doc.fillColor(INSTITUTIONAL_PALETTE.forest).rect(IDX_LEFT, y, IDX_TOTAL_W, 24).fill();
      doc.strokeColor(INSTITUTIONAL_PALETTE.forest).lineWidth(0.7).rect(IDX_LEFT, y, IDX_TOTAL_W, 24).stroke();
      doc.font(fonts.bold).fontSize(9.5).fillColor(INSTITUTIONAL_PALETTE.white);
      doc.text("S.No.", COL.sno.x + 2, y + 7, { width: COL.sno.w - 4, align: "center" });
      doc.text("Date of Experiment", COL.date.x + 2, y + 4, { width: COL.date.w - 4, align: "center" });
      doc.text("Name of Experiment", COL.name.x + 6, y + 7, { width: COL.name.w - 12, align: "center" });
      doc.text("Page No.", COL.page.x + 2, y + 7, { width: COL.page.w - 4, align: "center" });
      doc.text("Marks", COL.marks.x + 2, y + 7, { width: COL.marks.w - 4, align: "center" });
      doc.text("Status", COL.status.x + 2, y + 7, { width: COL.status.w - 4, align: "center" });
      doc.restore();
      return y + 24;
    };

    doc.addPage({ size: "A4", layout: "portrait", margin: 36 });
    let afterIdxHdr = drawInstitutionalHeader(doc, fonts, { ...logoOpts, compact: true, yStart: 36 });
    doc.font(fonts.bold).fontSize(14).fillColor(INSTITUTIONAL_PALETTE.forest).text(
      "INDEX",
      IDX_LEFT,
      afterIdxHdr + 4,
      { width: IDX_TOTAL_W, align: "center" }
    );
    doc.font(fonts.bold).fontSize(10.5).fillColor(INSTITUTIONAL_PALETTE.black).text(
      record.subjectName,
      IDX_LEFT,
      doc.y + 2,
      { width: IDX_TOTAL_W, align: "center" }
    );

    // Compact student info grid (no dashboard cards/progress bars)
    const metaY = doc.y + 8;
    doc.font(fonts.regular).fontSize(9.5).fillColor(INSTITUTIONAL_PALETTE.black);
    doc.text(`Student Name: ${student.fullName || student.registrationNumber}`, IDX_LEFT, metaY, {
      width: IDX_TOTAL_W * 0.58,
    });
    doc.text(`Registration No.: ${student.registrationNumber}`, IDX_LEFT + IDX_TOTAL_W * 0.58, metaY, {
      width: IDX_TOTAL_W * 0.42,
      align: "right",
    });
    doc.text(`Year & Semester: ${formatYearAndSemester(student.year, record.semester)}`, IDX_LEFT, metaY + 14, {
      width: IDX_TOTAL_W * 0.58,
    });
    doc.text(`Academic Year: ${record.academicYear}`, IDX_LEFT + IDX_TOTAL_W * 0.58, metaY + 14, {
      width: IDX_TOTAL_W * 0.42,
      align: "right",
    });

    let idxY = drawIndexTableHeader(metaY + 34);
    const indexRowPositions: Array<{ expId: string; pageIdx: number; y: number; rowH: number }> = [];

    for (const row of expRows) {
      doc.font(fonts.regular).fontSize(9.5);
      const titleH = doc.heightOfString(row.exp.title, { width: COL.name.w - 12 });
      const rowH = Math.max(24, Math.ceil(titleH) + 10);
      if (idxY + rowH > doc.page.height - 92) {
        doc.addPage({ size: "A4", layout: "portrait", margin: 36 });
        afterIdxHdr = drawInstitutionalHeader(doc, fonts, { ...logoOpts, compact: true, yStart: 36 });
        idxY = drawIndexTableHeader(afterIdxHdr + 8);
      }

      doc.save();
      doc.strokeColor(INSTITUTIONAL_PALETTE.border).lineWidth(0.5);
      doc.rect(COL.sno.x, idxY, COL.sno.w, rowH).stroke();
      doc.rect(COL.date.x, idxY, COL.date.w, rowH).stroke();
      doc.rect(COL.name.x, idxY, COL.name.w, rowH).stroke();
      doc.rect(COL.page.x, idxY, COL.page.w, rowH).stroke();
      doc.rect(COL.marks.x, idxY, COL.marks.w, rowH).stroke();
      doc.rect(COL.status.x, idxY, COL.status.w, rowH).stroke();

      const textY = idxY + 6;
      doc.font(fonts.regular).fontSize(9.5).fillColor(INSTITUTIONAL_PALETTE.black);
      doc.text(String(row.sNo), COL.sno.x + 2, textY, { width: COL.sno.w - 4, align: "center" });
      doc.text(row.dateStr, COL.date.x + 2, textY, { width: COL.date.w - 4, align: "center" });
      doc.text(row.exp.title, COL.name.x + 6, textY, { width: COL.name.w - 12, align: "left" });
      // Page number populated in pass 2 once experiments are laid out
      const marksText = row.publishedMarks !== null ? String(row.publishedMarks) : "";
      doc.text(marksText, COL.marks.x + 2, textY, { width: COL.marks.w - 4, align: "center" });
      doc.font(row.isApproved ? fonts.bold : fonts.regular).fillColor(
        row.isApproved ? INSTITUTIONAL_PALETTE.forest : INSTITUTIONAL_PALETTE.black
      );
      doc.text(row.statusLabel, COL.status.x + 2, textY, { width: COL.status.w - 4, align: "center" });
      doc.restore();

      indexRowPositions.push({
        expId: row.exp.canonicalId,
        pageIdx: doc.bufferedPageRange().count - 1,
        y: idxY,
        rowH,
      });
      idxY += rowH;
    }

    // Automatic Average Marks row at bottom of final index page
    const avgBoxH = 26;
    if (idxY + avgBoxH > doc.page.height - 60) {
      doc.addPage({ size: "A4", layout: "portrait", margin: 36 });
      afterIdxHdr = drawInstitutionalHeader(doc, fonts, { ...logoOpts, compact: true, yStart: 36 });
      idxY = afterIdxHdr + 12;
    }
    doc.save();
    doc.fillColor(INSTITUTIONAL_PALETTE.headerBg).rect(IDX_LEFT, idxY, IDX_TOTAL_W, avgBoxH).fill();
    doc.strokeColor(INSTITUTIONAL_PALETTE.forest).lineWidth(0.7).rect(IDX_LEFT, idxY, IDX_TOTAL_W, avgBoxH).stroke();
    doc.font(fonts.bold).fontSize(10).fillColor(INSTITUTIONAL_PALETTE.forest);
    doc.text(
      avgSummary.eligibleCount > 0
        ? `Average Marks (Approved Published): ${avgSummary.display}`
        : "Average Marks (Approved Published): ",
      IDX_LEFT + 10,
      idxY + 7,
      { width: IDX_TOTAL_W - 20, align: "right" }
    );
    doc.restore();

    // =========================================================================
    // PASS 1 — INDIVIDUAL EXPERIMENT RECORDS (NEW PAGE PER COMPLETED EXPERIMENT)
    // EXACTLY 5 SECTIONS: AIM, APPROACH, CODE, OUTPUT, VERIFIED STATUS
    // =========================================================================
    const completedRows = expRows.filter((r) => Boolean(r.accepted));
    const experimentStartPages = new Map<string, number>();

    const EXP_LEFT = 40;
    const EXP_W = doc.page.width - EXP_LEFT * 2;
    const PAGE_BOTTOM_LIMIT = doc.page.height - 56;

    const ensureSpace = (needed: number) => {
      if (doc.y + needed > PAGE_BOTTOM_LIMIT) {
        doc.addPage({ size: "A4", layout: "portrait", margin: 36 });
        doc.y = drawInstitutionalHeader(doc, fonts, { ...logoOpts, compact: true, yStart: 36 }) + 6;
        doc.x = EXP_LEFT;
      }
    };

    const drawPreformattedBlock = (text: string, fontSize: number) => {
      const lines = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
      doc.font(fonts.regular).fontSize(fontSize).fillColor(INSTITUTIONAL_PALETTE.black);
      for (const line of lines) {
        const printable = line.length > 0 ? line : " ";
        const h = Math.max(fontSize + 3, doc.heightOfString(printable, { width: EXP_W - 12 }));
        if (doc.y + h > PAGE_BOTTOM_LIMIT) {
          doc.addPage({ size: "A4", layout: "portrait", margin: 36 });
          doc.y = drawInstitutionalHeader(doc, fonts, { ...logoOpts, compact: true, yStart: 36 }) + 6;
        }
        doc.text(printable, EXP_LEFT + 6, doc.y, {
          width: EXP_W - 12,
          align: "left", // NEVER justify source code or terminal output!
          lineGap: 1.5,
        });
      }
    };

    for (const row of completedRows) {
      const sub = row.accepted;
      const exp = row.exp;
      const entry = row.entry;
      doc.addPage({ size: "A4", layout: "portrait", margin: 36 });
      const startPageNo = doc.bufferedPageRange().count;
      experimentStartPages.set(exp.canonicalId, startPageNo);

      const afterExpHdr = drawInstitutionalHeader(doc, fonts, { ...logoOpts, compact: true, yStart: 36 });
      doc.font(fonts.bold).fontSize(10).fillColor(INSTITUTIONAL_PALETTE.black);
      doc.text(`Experiment No.: ${row.sNo}`, EXP_LEFT, afterExpHdr + 2, { width: EXP_W / 2, align: "left" });
      doc.text(`Date of Experiment: ${row.dateStr || "—"}`, EXP_LEFT + EXP_W / 2, afterExpHdr + 2, {
        width: EXP_W / 2,
        align: "right",
      });
      doc.font(fonts.bold).fontSize(12.5).fillColor(INSTITUTIONAL_PALETTE.forest).text(
        exp.title,
        EXP_LEFT,
        afterExpHdr + 20,
        { width: EXP_W, align: "center" }
      );
      doc.y += 10;

      // 1. AIM
      ensureSpace(36);
      doc.font(fonts.bold).fontSize(11).fillColor(INSTITUTIONAL_PALETTE.forest).text("AIM", EXP_LEFT, doc.y);
      doc.y += 2;
      const cleanAim = stripMarkdownToPlain(entry?.aim || exp.description || "Not Available");
      doc.font(fonts.regular).fontSize(10.5).fillColor(INSTITUTIONAL_PALETTE.black).text(cleanAim, EXP_LEFT, doc.y, {
        width: EXP_W,
        align: "justify",
        lineGap: 2.5,
      });
      doc.y += 10;

      // 2. APPROACH (actual recorded approach only — never fabricated!)
      const cleanApproach = entry?.algorithm
        ? stripMarkdownToPlain(entry.algorithm)
        : extractAlgorithmText(stripMarkdownToPlain(exp.description || ""));
      ensureSpace(36);
      doc.font(fonts.bold).fontSize(11).fillColor(INSTITUTIONAL_PALETTE.forest).text("APPROACH", EXP_LEFT, doc.y);
      doc.y += 2;
      doc.font(fonts.regular).fontSize(10.5).fillColor(INSTITUTIONAL_PALETTE.black).text(
        cleanApproach || "Not recorded.",
        EXP_LEFT,
        doc.y,
        { width: EXP_W, align: "justify", lineGap: 2.5 }
      );
      doc.y += 10;

      // 3. CODE (student's actual accepted submitted code — never justified!)
      ensureSpace(40);
      doc.font(fonts.bold).fontSize(11).fillColor(INSTITUTIONAL_PALETTE.forest).text("CODE", EXP_LEFT, doc.y);
      doc.y += 4;
      drawPreformattedBlock(sub.code || "", 9.2);
      doc.y += 10;

      // 4. OUTPUT (actual recorded output — never hidden test inputs or expected outputs!)
      ensureSpace(40);
      doc.font(fonts.bold).fontSize(11).fillColor(INSTITUTIONAL_PALETTE.forest).text("OUTPUT", EXP_LEFT, doc.y);
      doc.y += 4;
      const recordedOut =
        sub.testResults?.find((tr: any) => typeof tr.output === "string" && tr.output.length > 0)?.output ||
        entry?.actualOutput ||
        "";
      drawPreformattedBlock(recordedOut || "Recorded output unavailable.", 9.5);
      doc.y += 14;

      // 5. VERIFIED STATUS (kept together on the same page!)
      ensureSpace(54);
      const boxY = doc.y;
      doc.save();
      doc.strokeColor(INSTITUTIONAL_PALETTE.forest).lineWidth(0.8).rect(EXP_LEFT, boxY, EXP_W, 44).stroke();
      doc.font(fonts.bold).fontSize(10.5).fillColor(
        row.isApproved ? INSTITUTIONAL_PALETTE.forest : INSTITUTIONAL_PALETTE.black
      );
      doc.text(
        `Verified Status: ${row.isApproved ? "APPROVED" : "NOT APPROVED"}`,
        EXP_LEFT + 10,
        boxY + 8,
        { width: EXP_W - 20 }
      );
      doc.font(fonts.regular).fontSize(9.5).fillColor(INSTITUTIONAL_PALETTE.muted);
      const verifyNote = row.isApproved
        ? `Verified by: ${facultyName}`
        : sub.facultyReviewStatus === "REJECTED"
        ? `Correction requested${sub.facultyReviewRemarks ? `: ${sub.facultyReviewRemarks}` : "."}`
        : "Pending faculty verification.";
      doc.text(verifyNote, EXP_LEFT + 10, boxY + 24, { width: EXP_W - 20 });
      doc.restore();
      doc.y = boxY + 52;
    }

    // =========================================================================
    // PASS 2 — POPULATE ACTUAL INDEX PAGE NUMBERS, WATERMARK & FOOTERS
    // =========================================================================
    for (const row of indexRowPositions) {
      const pg = experimentStartPages.get(row.expId);
      if (pg) {
        doc.switchToPage(row.pageIdx);
        doc.save();
        doc.font(fonts.bold).fontSize(9.5).fillColor(INSTITUTIONAL_PALETTE.forest).text(
          String(pg),
          COL.page.x + 2,
          row.y + 6,
          { width: COL.page.w - 4, align: "center" }
        );
        doc.restore();
      }
    }

    const pageRange = doc.bufferedPageRange();
    for (let i = pageRange.start + 1; i < pageRange.start + pageRange.count; i++) {
      doc.switchToPage(i);
      // Simple forest-green border, single diagonal reg-no watermark, consistent footer
      drawSimplePageBorder(doc);
      drawRegistrationWatermark(doc, student.registrationNumber, fonts);
      drawInstitutionalFooter(doc, fonts, i - pageRange.start + 1, pageRange.count);
    }

    const pdfBuffer: Buffer = await new Promise((resolve, reject) => {
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);
      doc.end();
    });

    const checksumSha256 = crypto.createHash("sha256").update(pdfBuffer).digest("hex");
    const { recordFilename } = buildLabRecordFilenames(
      student.registrationNumber,
      student.fullName,
      record.subjectName
    );
    void LAB_RECORD_TEMPLATE_VERSION;
    const filePath = path.join(STORAGE_DIR, recordFilename);
    try {
      await ensureStorageDir();
      await fs.writeFile(filePath, pdfBuffer);
    } catch (diskErr: any) {
      logger.warn("[LabRecordPDF] Ephemeral disk write skipped; streaming buffer directly", {
        recordId,
        error: diskErr?.message,
      });
    }

    // Supersede older active certificates for this record and persist the immutable new certificate snapshot
    await prisma.labRecordCertificate.updateMany({
      where: { laboratoryRecordId: recordId, status: "ACTIVE" },
      data: { status: "SUPERSEDED" },
    });
    await prisma.labRecordCertificate.create({
      data: {
        verificationId,
        laboratoryRecordId: recordId,
        studentMasterId: student.id,
        labAllocationId: alloc.id,
        registrationNumber: student.registrationNumber,
        studentName: student.fullName || student.registrationNumber,
        department: student.department || "Computer Science and Engineering",
        year: student.year,
        semester: record.semester,
        section: student.section || null,
        group: student.group,
        subjectCode: record.subjectCode,
        subjectName: record.subjectName,
        academicYear: record.academicYear,
        facultyName,
        recordVersion: nextVersion,
        completedPrograms: record.completedPrograms,
        totalPrograms: record.totalPrograms,
        completionPct: displayPct,
        verificationUrl,
        certificatePdfB64: standaloneCertBuffer.toString("base64"),
        status: "ACTIVE",
        issuedAt: generatedAt,
      },
    });

    const updatedRecord = await prisma.laboratoryRecord.update({
      where: { id: recordId },
      data: {
        pdfStatus: "READY",
        storageKey: recordFilename,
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
    select: { registrationNumber: true, fullName: true },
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

  const { canPreview, eligible } = evaluateLabRecordEligibility(
    record.completedPrograms,
    record.totalPrograms,
    record.approvalStatus
  );
  if (!canPreview) {
    throw new ApiError(
      "Complete at least one laboratory experiment before previewing or downloading the Laboratory Record PDF",
      403
    );
  }
  if (!eligible && record.approvalStatus !== "APPROVED") {
    // Allow inline preview of completed experiments; require faculty approval for final download
    // (Callers pass inline=true for preview; download requires full approval)
  }

  const { recordFilename: downloadName } = buildLabRecordFilenames(
    student?.registrationNumber || "STUDENT",
    student?.fullName || "STUDENT",
    record.subjectName
  );

  // Ensure an active certificate snapshot exists for the current record revision
  const activeCert = await prisma.labRecordCertificate.findFirst({
    where: { laboratoryRecordId: record.id, status: "ACTIVE" },
    select: { id: true, certificatePdfB64: true },
  });

  const filePath = record.storageKey ? path.join(STORAGE_DIR, record.storageKey) : null;
  if (
    filePath &&
    record.storageKey === downloadName &&
    record.pdfStatus === "READY" &&
    activeCert?.certificatePdfB64 &&
    (await fileExists(filePath))
  ) {
    const buffer = await fs.readFile(filePath);
    return { buffer, downloadName, record };
  }

  // Generate dynamically (deduplicated) and stream directly without relying on ephemeral disk
  const generated = await generateLabRecordPdfWithBuffer(record.id);
  return { buffer: generated.buffer, downloadName, record: generated.record };
}

export async function getAuthorizedStandaloneCertificatePdf(recordId: string, userId: string, role: string) {
  const { record } = await getAuthorizedLabRecordPdf(recordId, userId, role);
  const student = await prisma.studentMaster.findUnique({
    where: { id: record.studentMasterId },
    select: { registrationNumber: true, fullName: true },
  });
  let cert = await prisma.labRecordCertificate.findFirst({
    where: { laboratoryRecordId: record.id, status: "ACTIVE" },
    orderBy: { issuedAt: "desc" },
  });
  if (!cert || !cert.certificatePdfB64) {
    await generateLabRecordPdfWithBuffer(record.id);
    cert = await prisma.labRecordCertificate.findFirst({
      where: { laboratoryRecordId: record.id, status: "ACTIVE" },
      orderBy: { issuedAt: "desc" },
    });
  }
  if (!cert || !cert.certificatePdfB64) {
    throw new ApiError("Certificate snapshot could not be generated", 500);
  }
  const { certificateFilename } = buildLabRecordFilenames(
    student?.registrationNumber || cert.registrationNumber,
    student?.fullName || cert.studentName
  );
  return {
    buffer: Buffer.from(cert.certificatePdfB64, "base64"),
    downloadName: certificateFilename,
    verificationId: cert.verificationId,
    verificationUrl: cert.verificationUrl,
  };
}

export async function getPublicCertificateVerification(verificationId: string) {
  const cert = await prisma.labRecordCertificate.findUnique({
    where: { verificationId: (verificationId || "").trim() },
    select: {
      verificationId: true,
      status: true,
      issuedAt: true,
      revokedAt: true,
      recordVersion: true,
      registrationNumber: true,
      studentName: true,
      department: true,
      year: true,
      semester: true,
      section: true,
      group: true,
      subjectCode: true,
      subjectName: true,
      academicYear: true,
      facultyName: true,
      completedPrograms: true,
      totalPrograms: true,
      completionPct: true,
      verificationUrl: true,
    },
  });
  if (!cert) {
    throw new ApiError("Certificate not found or invalid verification identifier", 404);
  }
  return cert;
}

export async function getPublicCertificatePdf(verificationId: string) {
  const cert = await prisma.labRecordCertificate.findUnique({
    where: { verificationId: (verificationId || "").trim() },
    select: {
      verificationId: true,
      status: true,
      registrationNumber: true,
      studentName: true,
      certificatePdfB64: true,
    },
  });
  if (!cert || !cert.certificatePdfB64) {
    throw new ApiError("Certificate PDF not found", 404);
  }
  if (cert.status === "REVOKED") {
    throw new ApiError("This certificate has been revoked", 410);
  }
  const { certificateFilename } = buildLabRecordFilenames(cert.registrationNumber, cert.studentName);
  return {
    buffer: Buffer.from(cert.certificatePdfB64, "base64"),
    downloadName: certificateFilename,
    status: cert.status,
  };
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
      section: a.section || "-",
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
      section: a.section || "-",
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

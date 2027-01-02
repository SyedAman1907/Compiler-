import fs from "fs/promises";
import path from "path";

export const LAB_RECORD_TEMPLATE_VERSION = "v3-premium-institutional";

// Confirmed Premium Institutional Palette
export const INSTITUTIONAL_PALETTE = {
  forest: "#2D493B",
  gold: "#AD9258",
  black: "#000000",
  ink: "#111827",
  muted: "#4B5563",
  border: "#9CA3AF",
  headerBg: "#EDF2EF",
  white: "#FFFFFF",
  codeBg: "#FAFAFA",
};

function getFontsDir(): string {
  return process.env.LAB_RECORD_FONTS_DIR || path.resolve(__dirname, "../../assets/fonts");
}

export interface TimesFontBundle {
  regular: string;
  bold: string;
  italic: string;
  boldItalic: string;
  embedded: boolean;
  missingAssets: string[];
}

const FONT_CANDIDATES = {
  regular: ["TimesNewRoman-Regular.ttf", "Times New Roman.ttf", "times.ttf"],
  bold: ["TimesNewRoman-Bold.ttf", "Times New Roman Bold.ttf", "timesbd.ttf"],
  italic: ["TimesNewRoman-Italic.ttf", "Times New Roman Italic.ttf", "timesi.ttf"],
  boldItalic: ["TimesNewRoman-BoldItalic.ttf", "Times New Roman Bold Italic.ttf", "timesbi.ttf"],
} as const;

async function findFirstExisting(dir: string, names: readonly string[]): Promise<string | null> {
  for (const name of names) {
    const p = path.join(dir, name);
    try {
      await fs.access(p);
      return p;
    } catch {
      // continue
    }
  }
  return null;
}

/**
 * Detects licensed Times New Roman TTF files in `LAB_RECORD_FONTS_DIR` / `server/assets/fonts`.
 * Never silently substitutes Helvetica/Source Serif: if TTF assets are absent, uses standard
 * PDF base-14 Times fonts (`Times-Roman` family) and reports `embedded: false` + missing filenames.
 */
export async function resolveAndRegisterTimesFonts(doc: any): Promise<TimesFontBundle> {
  const fontsDir = getFontsDir();
  const [regPath, boldPath, italicPath, biPath] = await Promise.all([
    findFirstExisting(fontsDir, FONT_CANDIDATES.regular),
    findFirstExisting(fontsDir, FONT_CANDIDATES.bold),
    findFirstExisting(fontsDir, FONT_CANDIDATES.italic),
    findFirstExisting(fontsDir, FONT_CANDIDATES.boldItalic),
  ]);

  const missingAssets: string[] = [];
  if (!regPath) missingAssets.push("TimesNewRoman-Regular.ttf");
  if (!boldPath) missingAssets.push("TimesNewRoman-Bold.ttf");
  if (!italicPath) missingAssets.push("TimesNewRoman-Italic.ttf");
  if (!biPath) missingAssets.push("TimesNewRoman-BoldItalic.ttf");

  if (regPath && boldPath && italicPath && biPath) {
    doc.registerFont("TNR-Regular", regPath);
    doc.registerFont("TNR-Bold", boldPath);
    doc.registerFont("TNR-Italic", italicPath);
    doc.registerFont("TNR-BoldItalic", biPath);
    return {
      regular: "TNR-Regular",
      bold: "TNR-Bold",
      italic: "TNR-Italic",
      boldItalic: "TNR-BoldItalic",
      embedded: true,
      missingAssets: [],
    };
  }

  return {
    regular: "Times-Roman",
    bold: "Times-Bold",
    italic: "Times-Italic",
    boldItalic: "Times-BoldItalic",
    embedded: false,
    missingAssets,
  };
}

// =============================================================================
// PURE HELPERS (unit-testable)
// =============================================================================

/** Format laboratory name without duplicate "Laboratory Laboratory" or "Lab Lab". */
export function normalizeLaboratoryDisplayName(subjectName: string): string {
  let clean = String(subjectName || "Laboratory")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/(?:\s+(?:Lab|Laboratory))+$/i, "")
    .trim();
  if (!clean) clean = "Computer Science";
  return `${clean} Laboratory`;
}

/**
 * Exact download filename format: REGISTRATIONNUMBER_LABNAME.pdf
 * Examples:
 * - 24091A0514_Machine_Learning_Lab.pdf
 * - 24091A0514_Computer_Networks_and_Security_Lab.pdf
 * - 25091A0514_Operating_Systems_Lab.pdf
 * - 25091A0514_Database_Management_Systems_Lab.pdf
 */
export function buildInstitutionalLabFilename(
  registrationNumber: string,
  subjectName: string
): string {
  const reg =
    String(registrationNumber || "STUDENT")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, "") || "STUDENT";

  const baseLab = String(subjectName || "Laboratory")
    .trim()
    .replace(/&/g, "and")
    .replace(/(?:\s+(?:Lab|Laboratory))+$/i, "")
    .replace(/[^A-Za-z0-9\s_-]/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "") || "Laboratory";

  return `${reg}_${baseLab}_Lab.pdf`;
}

/** Sanitize Content-Disposition filename against header injection & path traversal. */
export function safeContentDispositionFilename(name: string): string {
  return path.basename(String(name || "Lab_Record.pdf")).replace(/[\r\n"\\/;]/g, "_");
}

/** DD-MM-YYYY format in Asia/Kolkata timezone. */
export function formatIstDateDDMMYYYY(d: Date | null | undefined): string {
  if (!d || Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(d);
  const dd = parts.find((p) => p.type === "day")?.value || "";
  const mm = parts.find((p) => p.type === "month")?.value || "";
  const yyyy = parts.find((p) => p.type === "year")?.value || "";
  return dd && mm && yyyy ? `${dd}-${mm}-${yyyy}` : "";
}

export function formatYearAndSemester(year?: number | null, semester?: number | null): string {
  const yrRoman =
    year === 1 ? "I" : year === 2 ? "II" : year === 3 ? "III" : year === 4 ? "IV" : String(year || "III");
  const semRoman = semester === 1 ? "I" : semester === 2 ? "II" : String(semester || "II");
  return `${yrRoman} B.Tech, ${semRoman} Semester`;
}

export interface IndexAverageItem {
  approved: boolean;
  publishedMarks: number | null; // null if pending/unpublished; 0 preserved!
  maxMarks: number;
}

/**
 * Automatic Average Marks strictly from approved experiments with published faculty marks.
 * - Excludes pending, unpublished, and unapproved experiments.
 * - Preserves genuine published 0.
 * - Handles differing maximum marks via mean of normalized scores converted to `scaleMax`.
 * - Returns null when no eligible marks exist (never NaN / Infinity / undefined).
 */
export function computeInstitutionalAverageMarks(
  items: IndexAverageItem[],
  defaultScaleMax = 20
): { average: number | null; scaleMax: number; eligibleCount: number; display: string } {
  const eligible = items.filter(
    (it) =>
      it.approved &&
      it.publishedMarks !== null &&
      it.publishedMarks !== undefined &&
      Number.isFinite(it.publishedMarks) &&
      Number.isFinite(it.maxMarks) &&
      it.maxMarks > 0
  );

  if (eligible.length === 0) {
    return { average: null, scaleMax: defaultScaleMax, eligibleCount: 0, display: "" };
  }

  const allSameMax = eligible.every((e) => e.maxMarks === eligible[0].maxMarks);
  const scaleMax = allSameMax ? eligible[0].maxMarks : defaultScaleMax;

  let avg: number;
  if (allSameMax) {
    const sum = eligible.reduce((acc, e) => acc + (e.publishedMarks as number), 0);
    avg = sum / eligible.length;
  } else {
    const meanRatio =
      eligible.reduce((acc, e) => acc + (e.publishedMarks as number) / e.maxMarks, 0) /
      eligible.length;
    avg = meanRatio * scaleMax;
  }

  const rounded = Math.round(avg * 100) / 100;
  if (!Number.isFinite(rounded)) {
    return { average: null, scaleMax, eligibleCount: 0, display: "" };
  }

  return {
    average: rounded,
    scaleMax,
    eligibleCount: eligible.length,
    display: `${rounded.toFixed(2)} / ${scaleMax}`,
  };
}

// =============================================================================
// DRAWING PRIMITIVES (A4 Portrait = 595.28 x 841.89 pt)
// =============================================================================

function drawCornerAccent(doc: any, x: number, y: number, dx: 1 | -1, dy: 1 | -1) {
  doc.save();
  doc.strokeColor(INSTITUTIONAL_PALETTE.gold).lineWidth(1.2);
  doc.moveTo(x, y + dy * 18).lineTo(x, y).lineTo(x + dx * 18, y).stroke();
  doc.moveTo(x + dx * 4, y + dy * 12).lineTo(x + dx * 4, y + dy * 4).lineTo(x + dx * 12, y + dy * 4).stroke();
  doc.fillColor(INSTITUTIONAL_PALETTE.gold).circle(x + dx * 7, y + dy * 7, 1.6).fill();
  doc.restore();
}

export function drawCertificateBorder(doc: any) {
  const w = doc.page.width;
  const h = doc.page.height;
  // Pure white background
  doc.save();
  doc.fillColor(INSTITUTIONAL_PALETTE.white).rect(0, 0, w, h).fill();
  // Forest-green outer border (#2D493B)
  doc.strokeColor(INSTITUTIONAL_PALETTE.forest).lineWidth(3).rect(22, 22, w - 44, h - 44).stroke();
  // Thin muted-gold inner border (#AD9258)
  doc.strokeColor(INSTITUTIONAL_PALETTE.gold).lineWidth(1).rect(30, 30, w - 60, h - 60).stroke();
  // Ornamental corners
  drawCornerAccent(doc, 34, 34, 1, 1);
  drawCornerAccent(doc, w - 34, 34, -1, 1);
  drawCornerAccent(doc, 34, h - 34, 1, -1);
  drawCornerAccent(doc, w - 34, h - 34, -1, -1);
  doc.restore();
}

export function drawSimplePageBorder(doc: any) {
  const w = doc.page.width;
  const h = doc.page.height;
  doc.save();
  doc.strokeColor(INSTITUTIONAL_PALETTE.forest).lineWidth(1.2).rect(24, 24, w - 48, h - 48).stroke();
  doc.restore();
}

export function drawRegistrationWatermark(doc: any, registrationNumber: string, fonts: TimesFontBundle) {
  const reg = String(registrationNumber || "").trim().toUpperCase();
  if (!reg) return;
  const w = doc.page.width;
  const h = doc.page.height;
  doc.save();
  doc.translate(w / 2, h / 2);
  doc.rotate(-35);
  doc.fillColor(INSTITUTIONAL_PALETTE.forest);
  doc.fillOpacity(0.06);
  doc.font(fonts.bold).fontSize(68);
  const textW = doc.widthOfString(reg);
  doc.text(reg, -textW / 2, -30, { lineBreak: false });
  doc.restore();
}

export function drawInstitutionalHeader(
  doc: any,
  fonts: TimesFontBundle,
  opts: {
    rgmcetLogoPath?: string | null;
    cseLogoPath?: string | null;
    compact?: boolean;
    yStart?: number;
  }
) {
  const w = doc.page.width;
  const y = opts.yStart ?? (opts.compact ? 38 : 48);
  const logoSize = opts.compact ? 42 : 56;
  const leftLogoX = opts.compact ? 38 : 48;
  const rightLogoX = w - (opts.compact ? 38 : 48) - logoSize;

  if (opts.rgmcetLogoPath) {
    try {
      doc.image(opts.rgmcetLogoPath, leftLogoX, y, { fit: [logoSize, logoSize], align: "center", valign: "center" });
    } catch {
      // ignore invalid image
    }
  }
  if (opts.cseLogoPath) {
    try {
      doc.image(opts.cseLogoPath, rightLogoX, y, { fit: [logoSize, logoSize], align: "center", valign: "center" });
    } catch {
      // ignore invalid image
    }
  }

  const textLeft = leftLogoX + logoSize + 8;
  const textWidth = rightLogoX - 8 - textLeft;

  doc.save();
  doc.font(fonts.bold).fontSize(opts.compact ? 9.2 : 9.8).fillColor(INSTITUTIONAL_PALETTE.forest);
  doc.text("RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING & TECHNOLOGY", textLeft, y + 3, {
    width: textWidth,
    align: "center",
    lineBreak: false,
  });
  doc.y = y + (opts.compact ? 14 : 16);
  doc.font(fonts.bold).fontSize(opts.compact ? 8 : 9.2).fillColor(INSTITUTIONAL_PALETTE.black);
  doc.text("(AUTONOMOUS)", textLeft, doc.y, { width: textWidth, align: "center" });
  if (!opts.compact) {
    doc.font(fonts.regular).fontSize(8.5).fillColor(INSTITUTIONAL_PALETTE.muted);
    doc.text("NANDYAL – 518501, ANDHRA PRADESH", textLeft, doc.y + 1, { width: textWidth, align: "center" });
  }
  doc.font(fonts.bold).fontSize(opts.compact ? 8.5 : 10).fillColor(INSTITUTIONAL_PALETTE.forest);
  doc.text("DEPARTMENT OF COMPUTER SCIENCE & ENGINEERING", textLeft, doc.y + 2, {
    width: textWidth,
    align: "center",
  });
  const ruleY = Math.max(doc.y + 6, y + logoSize + 4);
  doc.strokeColor(INSTITUTIONAL_PALETTE.gold).lineWidth(0.8).moveTo(opts.compact ? 38 : 48, ruleY).lineTo(w - (opts.compact ? 38 : 48), ruleY).stroke();
  doc.restore();
  return ruleY + 10;
}

/**
 * Renders Page 1 — Premium Institutional Laboratory Certificate (NO watermark).
 * Uses neutral framing (no gender inference) when salutation is not recorded.
 */
export function renderInstitutionalCertificatePage(
  doc: any,
  fonts: TimesFontBundle,
  input: {
    studentName: string;
    salutation?: string | null;
    registrationNumber: string;
    year: number;
    semester: number;
    subjectName: string;
    academicYear: string;
    isComplete: boolean;
    rgmcetLogoPath?: string | null;
    cseLogoPath?: string | null;
  }
) {
  const w = doc.page.width;
  const marginX = 56;
  const contentW = w - marginX * 2;

  drawCertificateBorder(doc);
  const afterHeaderY = drawInstitutionalHeader(doc, fonts, {
    rgmcetLogoPath: input.rgmcetLogoPath,
    cseLogoPath: input.cseLogoPath,
    compact: false,
    yStart: 54,
  });

  // Heading: LABORATORY CERTIFICATE (24pt bold) OR PROVISIONAL LABORATORY RECORD
  const heading = input.isComplete ? "LABORATORY CERTIFICATE" : "PROVISIONAL LABORATORY RECORD";
  const headingY = Math.max(afterHeaderY + 52, 200);
  doc.save();
  doc.font(fonts.bold).fontSize(input.isComplete ? 24 : 20).fillColor(INSTITUTIONAL_PALETTE.forest);
  doc.text(heading, marginX, headingY, { width: contentW, align: "center" });
  const underlineW = Math.min(280, contentW - 40);
  const ulY = doc.y + 4;
  doc.strokeColor(INSTITUTIONAL_PALETTE.gold).lineWidth(1.4).moveTo((w - underlineW) / 2, ulY).lineTo((w + underlineW) / 2, ulY).stroke();
  doc.restore();

  if (!input.isComplete) {
    doc.save();
    doc.font(fonts.italic).fontSize(10.5).fillColor(INSTITUTIONAL_PALETTE.muted);
    doc.text(
      "(Incomplete — issued for progress reference only; does not certify final completion)",
      marginX,
      ulY + 12,
      { width: contentW, align: "center" }
    );
    doc.restore();
  }

  // Exact justified certification paragraph (16pt Times New Roman, 2.0 line spacing)
  const labDisplay = normalizeLaboratoryDisplayName(input.subjectName);
  const yearSem = formatYearAndSemester(input.year, input.semester);
  const salutation = input.salutation?.trim() ? `${input.salutation.trim()} ` : "";
  const completionVerb = input.isComplete
    ? "has successfully completed the prescribed experiments in the"
    : "has partially completed the prescribed experiments in the";

  const bodyY = input.isComplete ? ulY + 58 : ulY + 48;
  doc.x = marginX;
  doc.y = bodyY;
  doc.fillColor(INSTITUTIONAL_PALETTE.black).fontSize(16);

  const lineGap = 16; // produces ~2.0 line spacing on 16pt Times New Roman
  doc
    .font(fonts.regular)
    .text(`This is to certify that ${salutation}`, marginX, bodyY, {
      width: contentW,
      align: "justify",
      lineGap,
      continued: true,
    })
    .font(fonts.bold)
    .text(input.studentName.trim().toUpperCase(), { underline: true, continued: true })
    .font(fonts.regular)
    .text(", bearing Registration No. ", { underline: false, continued: true })
    .font(fonts.bold)
    .text(input.registrationNumber.trim().toUpperCase(), { underline: true, continued: true })
    .font(fonts.regular)
    .text(", of ", { underline: false, continued: true })
    .font(fonts.bold)
    .text(yearSem, { underline: true, continued: true })
    .font(fonts.regular)
    .text(`, ${completionVerb} `, { underline: false, continued: true })
    .font(fonts.bold)
    .text(labDisplay, { underline: true, continued: true })
    .font(fonts.regular)
    .text(" ", { underline: false, continued: true })
    .text("of the Computer Science and Engineering (CSE) branch, as prescribed by RGMCET (Autonomous), Nandyal, for the academic year ", {
      underline: false,
      continued: true,
    })
    .font(fonts.bold)
    .text(input.academicYear, { underline: true, continued: true })
    .font(fonts.regular)
    .text(".", { underline: false, continued: false });

  // Symmetrical blank signature blocks (no fake signatures/stamps!)
  const sigRow1Y = Math.max(doc.y + 82, 545);
  const colW = (contentW - 40) / 2;
  const leftX = marginX;
  const rightX = marginX + colW + 40;

  doc.save();
  doc.font(fonts.bold).fontSize(12).fillColor(INSTITUTIONAL_PALETTE.black);
  doc.text("Signature of Staff Member", leftX, sigRow1Y, { width: colW, align: "left" });
  doc.text("Signature of HOD", rightX, sigRow1Y, { width: colW, align: "right" });

  doc.font(fonts.regular).fontSize(11.5);
  doc.text("Date: ______________________", leftX, sigRow1Y + 46, { width: colW, align: "left" });

  const sigRow2Y = Math.min(725, sigRow1Y + 130);
  doc.font(fonts.bold).fontSize(12);
  doc.text("Signature of Internal Examiner", leftX, sigRow2Y, { width: colW, align: "left" });
  doc.text("Signature of External Examiner", rightX, sigRow2Y, { width: colW, align: "right" });
  doc.restore();
}

export function drawInstitutionalFooter(
  doc: any,
  fonts: TimesFontBundle,
  pageNumber: number,
  totalPages: number
) {
  const w = doc.page.width;
  const h = doc.page.height;
  // Temporarily clear bottom margin so drawing near the bottom NEVER triggers an extra blank page!
  const prevBottomMargin = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  doc.save();
  doc.font(fonts.regular).fontSize(9).fillColor(INSTITUTIONAL_PALETTE.muted);
  doc.text(`Page ${pageNumber} of ${totalPages}`, 36, h - 40, {
    width: w - 72,
    align: "center",
    lineBreak: false,
  });
  doc.restore();
  doc.page.margins.bottom = prevBottomMargin;
}

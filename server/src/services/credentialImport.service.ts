import { AllocationGroup } from "@prisma/client";
import { prisma } from "../lib/prisma";
import argon2 from "argon2";
import { parse as parseCsv } from "csv-parse/sync";
import { ApiError } from "../middleware/error";
import { env } from "../config/env";
import { normalizeDob } from "../utils/dateNormalization";

// exceljs is loaded lazily to avoid TypeScript declaration incompatibility
// with this project's tsconfig (NodeNext module resolution).
function loadExcelJS(): any {
  return require("exceljs");
}

// single shared prisma imported above

const ALIASES: Record<string, string> = {
  "registration number": "registrationNumber",
  "reg no": "registrationNumber",
  "regno": "registrationNumber",
  "roll number": "registrationNumber",
  "roll no": "registrationNumber",
  "hall ticket number": "registrationNumber",
  "htno": "registrationNumber",
  "ht no": "registrationNumber",
  "student id": "registrationNumber",
  dob: "dateOfBirth",
  "date of birth": "dateOfBirth",
  "birth date": "dateOfBirth",
  "student name": "studentName",
  name: "studentName",
  "academic batch": "academicBatch",
  batch: "academicBatch",
  year: "year",
  semester: "semester",
  section: "section",
  group: "group",
  department: "department",
  email: "email",
  "mobile number": "mobileNumber",
  mobilenumber: "mobileNumber",
};

function normalizeHeader(h: string): string {
  return h
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mapHeader(raw: string): string | null {
  const norm = normalizeHeader(raw);
  if (ALIASES[norm]) return ALIASES[norm];
  if (norm === "registrationnumber") return "registrationNumber";
  if (norm === "dateofbirth") return "dateOfBirth";
  if (norm === "studentname") return "studentName";
  if (norm === "academicbatch") return "academicBatch";
  if (norm === "mobilenumber") return "mobileNumber";
  return null;
}

function parseExcelSerialDate(serial: number): Date {
  const excelEpoch = new Date(Date.UTC(1899, 11, 30));
  return new Date(excelEpoch.getTime() + serial * 24 * 60 * 60 * 1000);
}

function parseDateCell(cell: any): { date: Date | null; raw: string | null; ambiguous: boolean } {
  if (cell == null || cell === "") return { date: null, raw: null, ambiguous: false };

  if (typeof cell === "number") {
    const d = parseExcelSerialDate(cell);
    return { date: d, raw: cell.toString(), ambiguous: false };
  }

  const str = String(cell).trim();
  if (!str) return { date: null, raw: null, ambiguous: false };

  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const d = new Date(Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3])));
    return { date: d, raw: str, ambiguous: false };
  }

  const dmyMatch = str.match(/^(\d{1,2})[\/](\d{1,2})[\/](\d{4})$/) || str.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day) {
      return { date: d, raw: str, ambiguous: false };
    }
    return { date: null, raw: str, ambiguous: false };
  }

  const mdyMatch = str.match(/^(\d{1,2})[\/](\d{1,2})[\/](\d{4})$/);
  if (mdyMatch) {
    const m = Number(mdyMatch[1]);
    const day = Number(mdyMatch[2]);
    const year = Number(mdyMatch[3]);
    if (m > 12 && day <= 12) {
      return { date: null, raw: str, ambiguous: true };
    }
    const d = new Date(Date.UTC(year, m - 1, day));
    if (d.getUTCFullYear() === year && d.getUTCMonth() === m - 1 && d.getUTCDate() === day) {
      return { date: d, raw: str, ambiguous: true };
    }
  }

  return { date: null, raw: str, ambiguous: false };
}

function isFutureDOB(date: Date): boolean {
  const today = new Date();
  today.setUTCHours(23, 59, 59, 999);
  return date > today;
}

export interface ImportRecordPreview {
  rowNumber: number;
  registrationNumber: string | null;
  studentName: string | null;
  dateOfBirth: string | null;
  dateOfBirthRaw: string | null;
  dateParsed: string | null;
  academicBatch: string | null;
  year: number | null;
  semester: number | null;
  section: string | null;
  group: string | null;
  department: string | null;
  email: string | null;
  mobileNumber: string | null;
  status: "valid" | "invalid" | "duplicate" | "unmatched" | "ambiguous";
  reason: string | null;
}

export interface ImportErrorPreview {
  rowNumber: number;
  registrationNumber: string | null;
  dob: string | null;
  error: string;
}

export interface ImportPreview {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  matchedRows: number;
  unmatchedRows: number;
  readyRows: number;
  records: ImportRecordPreview[];
  errors: ImportErrorPreview[];
}

export async function previewFile(fileBuffer: Buffer, fileName: string, fileType: string): Promise<ImportPreview> {
  let rows: Array<Record<string, any>> = [];

  const lower = fileName.toLowerCase();
  const isExcel = lower.endsWith(".xlsx") || lower.endsWith(".xls");
  const isCsv = lower.endsWith(".csv");

  if (!isExcel && !isCsv) {
    // Fallback by mime type
    if (fileType.includes("sheet") || fileType.includes("excel") || fileType.includes("spreadsheet")) {
      // treat as excel
    } else {
      // default to csv parse attempt
    }
  }

  if (isExcel) {
    if (!fileBuffer || fileBuffer.length === 0) {
      throw new ApiError("Uploaded file is empty", 400);
    }
    if (
      fileBuffer.length >= 4 &&
      fileBuffer[0] === 0xd0 &&
      fileBuffer[1] === 0xcf &&
      fileBuffer[2] === 0x11 &&
      fileBuffer[3] === 0xe0
    ) {
      throw new ApiError(
        "Legacy .xls binary format is not supported. Please save or export as .xlsx or .csv and upload again.",
        400
      );
    }
    const ExcelJS = loadExcelJS();
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(fileBuffer);
    } catch {
      throw new ApiError(
        "Unable to read Excel workbook. Ensure the file is a valid, unencrypted .xlsx or .csv file.",
        400
      );
    }
    const worksheet = workbook.worksheets[0];
    if (!worksheet) throw new ApiError("No worksheet found in file", 400);

    // Detect actual header row (handles merged title banners like Row 1 = "RGMCET - Automation", Row 2 = headers)
    let headerRowNum = 1;
    let headers: string[] = [];
    const maxScan = Math.min(10, worksheet.rowCount || 10);
    for (let r = 1; r <= maxScan; r++) {
      const candidate: string[] = [];
      worksheet.getRow(r).eachCell({ includeEmpty: true }, (cell: any, colNumber: number) => {
        const val = cell.value && typeof cell.value === "object" && "text" in cell.value
          ? String(cell.value.text)
          : cell.value != null
          ? String(cell.value)
          : "";
        candidate[colNumber - 1] = mapHeader(val) || `col_${colNumber - 1}`;
      });
      if (candidate.includes("registrationNumber") && candidate.includes("dateOfBirth")) {
        headerRowNum = r;
        headers = candidate;
        break;
      }
    }
    if (headers.length === 0) {
      throw new ApiError("File must contain Registration Number (HTNO / Roll No) and Date of Birth (DoB) columns", 400);
    }

    worksheet.eachRow((row: any, rowNumber: number) => {
      if (rowNumber <= headerRowNum) return;
      const record: Record<string, any> = {};
      let hasAnyValue = false;
      headers.forEach((h, i) => {
        const v = row.getCell(i + 1).value;
        if (v !== null && v !== undefined && String(v).trim() !== "") {
          hasAnyValue = true;
        }
        record[h] = v;
      });
      if (hasAnyValue) rows.push(record);
    });
  } else {
    const content = fileBuffer.toString("utf8");
    const records = parseCsv(content, { columns: true, skip_empty_lines: true, trim: true }) as any[];
    for (const rec of records) {
      const mapped: Record<string, any> = {};
      for (const [rawKey, val] of Object.entries(rec)) {
        mapped[mapHeader(rawKey) || rawKey] = val;
      }
      rows.push(mapped);
    }
  }

  if (rows.length === 0) {
    throw new ApiError("File contains no data rows", 400);
  }

  const keys = Object.keys(rows[0]);
  const hasReg = keys.includes("registrationNumber");
  const hasDob = keys.includes("dateOfBirth");
  if (!hasReg || !hasDob) {
    throw new ApiError("File must contain Registration Number and Date of Birth columns", 400);
  }

  const allRegNos = await prisma.studentMaster.findMany({
    select: { registrationNumber: true },
  });
  const existingRegNos = new Set(allRegNos.map((s) => s.registrationNumber.toUpperCase()));

  const regList = rows.map((r) => String(r.registrationNumber || "")).filter(Boolean);
  const existingUsers = await prisma.user.findMany({
    where: { registrationNumber: { in: regList } },
    select: { registrationNumber: true },
  });
  const existingUserRegNos = new Set(existingUsers.map((u) => u.registrationNumber!.toUpperCase()));

  const records: ImportRecordPreview[] = [];
  const errors: ImportErrorPreview[] = [];
  let validRows = 0;
  let invalidRows = 0;
  let duplicateRows = 0;
  let matchedRows = 0;
  let unmatchedRows = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNumber = i + 2;
    const regNo = row.registrationNumber ? String(row.registrationNumber).trim() : null;
    const dobRaw = row.dateOfBirth != null ? String(row.dateOfBirth).trim() : null;
    const studentName = row.studentName ? String(row.studentName).trim() : null;
    const academicBatch = row.academicBatch ? String(row.academicBatch).trim() : null;
    const year = row.year != null ? Number(row.year) : null;
    const semester = row.semester != null ? Number(row.semester) : null;
    const section = row.section ? String(row.section).trim() : null;
    const group = row.group ? String(row.group).trim() : null;
    const department = row.department ? String(row.department).trim() : null;
    const email = row.email ? String(row.email).trim() : null;
    const mobileNumber = row.mobileNumber ? String(row.mobileNumber).trim() : null;

    let status: ImportRecordPreview["status"] = "invalid";
    let reason: string | null = null;
    let dateParsed: string | null = null;
    let ambiguous = false;

    if (!regNo) {
      status = "invalid";
      reason = "Registration number is required";
      invalidRows++;
    } else if (!dobRaw) {
      status = "invalid";
      reason = "Date of birth is required";
      invalidRows++;
    } else {
      const parsed = normalizeDob(row.dateOfBirth);
      ambiguous = parsed.ambiguous;
      if (!parsed.iso) {
        status = parsed.ambiguous ? "ambiguous" : "invalid";
        reason = parsed.error || `Invalid date format: ${dobRaw}`;
        invalidRows++;
      } else {
        dateParsed = parsed.iso;
        const regUpper = regNo.toUpperCase();
        if (existingUserRegNos.has(regUpper)) {
          status = "duplicate";
          reason = "Account already exists for this registration number";
          duplicateRows++;
        } else if (!existingRegNos.has(regUpper)) {
          status = "unmatched";
          reason = "Registration number not found in official student records";
          unmatchedRows++;
        } else {
          status = "valid";
          matchedRows++;
          validRows++;
        }
      }
    }

    records.push({
      rowNumber,
      registrationNumber: regNo,
      studentName,
      dateOfBirth: ambiguous ? `(ambiguous) ${dobRaw}` : dobRaw,
      dateOfBirthRaw: dobRaw,
      dateParsed,
      academicBatch,
      year: year && Number.isFinite(year) ? year : null,
      semester: semester && Number.isFinite(semester) ? semester : null,
      section,
      group,
      department,
      email,
      mobileNumber,
      status,
      reason,
    });

    if (ambiguous || (reason && status === "invalid")) {
      errors.push({
        rowNumber,
        registrationNumber: regNo,
        dob: dobRaw,
        error: reason || "Ambiguous date - requires confirmation",
      });
    }
  }

  return {
    totalRows: rows.length,
    validRows,
    invalidRows,
    duplicateRows,
    matchedRows,
    unmatchedRows,
    readyRows: validRows,
    records,
    errors,
  };
}

export interface ConfirmResult {
  imported: number;
  skipped: number;
}

export async function confirmImport(
  fileName: string,
  importedBy: string | undefined,
  recordsToImport: ImportRecordPreview[]
): Promise<ConfirmResult> {
  let imported = 0;
  let skipped = 0;

  const result = await prisma.$transaction(async (tx) => {
    const importRecord = await tx.credentialImport.create({
      data: {
        fileName,
        status: "PROCESSING",
        totalRows: recordsToImport.length,
        importedBy,
      },
    });

    const errorLog: any[] = [];

    for (const rec of recordsToImport) {
      if (rec.status !== "valid" || !rec.registrationNumber || !rec.dateParsed) {
        skipped++;
        continue;
      }

      const regUpper = rec.registrationNumber.toUpperCase();

      const studentMaster = await tx.studentMaster.findUnique({
        where: { registrationNumber: regUpper },
      });
      if (!studentMaster) {
        skipped++;
        errorLog.push({ importId: importRecord.id, rowNumber: rec.rowNumber, registrationNumber: regUpper, dob: rec.dateOfBirthRaw, error: "Not in student master" });
        continue;
      }

      const existing = await tx.user.findUnique({ where: { registrationNumber: regUpper } });
      if (existing) {
        skipped++;
        errorLog.push({ importId: importRecord.id, rowNumber: rec.rowNumber, registrationNumber: regUpper, dob: rec.dateOfBirthRaw, error: "Account already exists" });
        continue;
      }

      const dobHash = await argon2.hash(rec.dateParsed + env.DOB_PEPPER);
      const disabledHash = await argon2.hash("disabled-dob-auth-" + regUpper);

      const protectContact = Boolean(studentMaster.profileCompleted);

      await tx.studentMaster.update({
        where: { id: studentMaster.id },
        data: {
          dobHash,
          dobConfigured: true,
          ...(!protectContact && rec.email ? { email: rec.email } : {}),
          ...(!protectContact && rec.mobileNumber ? { mobileNumber: rec.mobileNumber } : {}),
          ...(rec.department ? { department: rec.department } : {}),
          ...(rec.year != null ? { year: rec.year } : {}),
          ...(rec.semester != null ? { semester: rec.semester } : {}),
          ...(rec.section ? { section: rec.section } : {}),
          ...(rec.group ? { group: rec.group as AllocationGroup } : {}),
        },
      });

      await tx.user.create({
        data: {
          email: studentMaster.email || `${regUpper.toLowerCase()}@college.edu`,
          passwordHash: disabledHash,
          fullName: studentMaster.fullName || rec.studentName || regUpper,
          registrationNumber: studentMaster.registrationNumber,
          department: studentMaster.department || null,
          year: studentMaster.year,
          semester: studentMaster.semester,
          section: studentMaster.section || null,
          collegeName: null,
          role: "STUDENT",
          status: "ACTIVE",
          emailVerified: false,
        },
      });

      imported++;
    }

    const invalidCount = recordsToImport.filter((r) => r.status === "invalid").length;
    const duplicateCount = recordsToImport.filter((r) => r.status === "duplicate").length;
    const matchedCount = recordsToImport.filter((r) => r.status === "valid").length;
    const unmatchedCount = recordsToImport.filter((r) => r.status === "unmatched").length;

    await tx.credentialImport.update({
      where: { id: importRecord.id },
      data: {
        status: "IMPORTED",
        validRows: imported,
        invalidRows: invalidCount,
        duplicateRows: duplicateCount,
        matchedRows: matchedCount,
        unmatchedRows: unmatchedCount,
        importedRows: imported,
        importLog: { errors: errorLog },
      },
    });

    return { imported, skipped };
  });

  return result;
}

export async function listImports() {
  return prisma.credentialImport.findMany({
    orderBy: { importedAt: "desc" },
    select: {
      id: true, fileName: true, status: true, totalRows: true, validRows: true,
      invalidRows: true, duplicateRows: true, matchedRows: true, unmatchedRows: true,
      importedRows: true, importedBy: true, importedAt: true,
    },
  });
}

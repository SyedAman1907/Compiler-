import crypto from "crypto";
import argon2 from "argon2";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { parse as parseCsv } from "csv-parse/sync";
import { AllocationGroup } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { env } from "@/config/env";
import { ApiError } from "@/middleware/error";
import { invalidateCachePrefix } from "@/lib/cache";
import { triggerPlacementRecalc } from "./placementSync.service";
import { normalizeDob } from "@/utils/dateNormalization";
import {
  getStudentMasterHealth,
  lookupStudentsByRegNos,
  normalizeFullName,
  normalizeRegNo,
} from "@/lib/studentMasterDb";

export interface AllocationUploadRow {
  rowNumber: number;
  registrationNumber: string;
  uploadedName: string | null;
  uploadedDob?: string | null;
  uploadedEmail?: string | null;
  uploadedMobile?: string | null;
  credentialsPending?: boolean;
  profileIncomplete?: boolean;
  officialName: string | null;
  officialDepartment: string | null;
  officialYear: number | null;
  officialSemester: number | null;
  officialSection: string | null;
  officialGroup: string | null;
  status:
    | "valid"
    | "new_student"
    | "missing_credentials"
    | "name_mismatch"
    | "not_found"
    | "duplicate"
    | "already_allocated"
    | "faculty_conflict"
    | "academic_mismatch"
    | "invalid";
  reason: string | null;
  existingFacultyName?: string | null;
}

function extractCellText(val: unknown): string {
  if (val == null) return "";
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return String(val).trim();
  }
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === "object") {
    const obj = val as Record<string, any>;
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((r: any) => String(r?.text ?? "")).join("").trim();
    }
    if (typeof obj.text === "string") return obj.text.trim();
    if (obj.result != null) return extractCellText(obj.result);
    if (obj.hyperlink && obj.text) return String(obj.text).trim();
  }
  return String(val).trim();
}

function isZipBuffer(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

function isLegacyXlsBuffer(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  );
}

function extractRowsFromMatrix(rows: string[][]): Array<{ regNo: string; name: string | null; dob: string | null; email: string | null; mobile: string | null }> {
  if (rows.length === 0) return [];
  let headerRowIdx = -1;
  let regIdx = -1;
  let nameIdx = -1;
  let dobIdx = -1;
  let emailIdx = -1;
  let mobileIdx = -1;
  const maxScan = Math.min(10, rows.length);
  for (let r = 0; r < maxScan; r++) {
    const headers = rows[r].map((h) => String(h || "").trim().toLowerCase());
    const foundReg = headers.findIndex((h) =>
      /(reg|roll|htno|hall\s*ticket|registration)/.test(h)
    );
    if (foundReg >= 0) {
      headerRowIdx = r;
      regIdx = foundReg;
      nameIdx = headers.findIndex((h) => /(name|student)/.test(h));
      dobIdx = headers.findIndex((h) => /(dob|birth|date\s*of\s*birth)/.test(h));
      emailIdx = headers.findIndex((h) => /(email|mail)/.test(h));
      mobileIdx = headers.findIndex((h) => /(mobile|phone|contact)/.test(h));
      break;
    }
  }
  const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
  const colReg = regIdx >= 0 ? regIdx : 0;
  const out: Array<{ regNo: string; name: string | null; dob: string | null; email: string | null; mobile: string | null }> = [];
  for (let i = startRow; i < rows.length; i++) {
    const reg = normalizeRegNo(rows[i][colReg]);
    if (!reg || /^(REG|ROLL|REGISTRATION|HTNO)/i.test(reg)) continue;
    const nm = nameIdx >= 0 ? String(rows[i][nameIdx] || "").trim() || null : null;
    const dob = dobIdx >= 0 ? String(rows[i][dobIdx] || "").trim() || null : null;
    const email = emailIdx >= 0 ? String(rows[i][emailIdx] || "").trim() || null : null;
    const mobile = mobileIdx >= 0 ? String(rows[i][mobileIdx] || "").trim() || null : null;
    out.push({ regNo: reg, name: nm, dob, email, mobile });
  }
  return out;
}

function parseRowsFromBuffer(fileName: string, buffer: Buffer): Array<{ regNo: string; name: string | null; dob: string | null; email: string | null; mobile: string | null }> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".csv") || (!isZipBuffer(buffer) && !isLegacyXlsBuffer(buffer))) {
    const records = parseCsv(buffer.toString("utf8"), {
      skip_empty_lines: true,
      relax_column_count: true,
    }) as string[][];
    return extractRowsFromMatrix(records.map((r) => r.map((c) => String(c ?? "").trim())));
  }
  return [];
}

async function parseRowsAsync(fileName: string, buffer: Buffer): Promise<Array<{ regNo: string; name: string | null; dob: string | null; email: string | null; mobile: string | null }>> {
  if (!buffer || buffer.length === 0) {
    throw new ApiError("Uploaded file is empty. Please select a valid .xlsx or .csv file.", 400);
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".csv")) {
    return parseRowsFromBuffer(fileName, buffer);
  }
  if (isLegacyXlsBuffer(buffer)) {
    try {
      const wb = XLSX.read(buffer, { type: "buffer" });
      const firstSheetName = wb.SheetNames[0];
      if (!firstSheetName) {
        throw new ApiError("No worksheet found in the uploaded .xls file.", 400);
      }
      const ws = wb.Sheets[firstSheetName];
      const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as unknown[][];
      const rows = matrix
        .map((row) => (Array.isArray(row) ? row.map((c) => extractCellText(c)) : []))
        .filter((vals) => vals.some(Boolean));
      return extractRowsFromMatrix(rows);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(
        "Unable to read .xls workbook. Ensure the file is an unencrypted, valid .xls, .xlsx, or .csv file.",
        400
      );
    }
  }
  if (!isZipBuffer(buffer)) {
    // Some .xls exports are actually HTML/CSV/TSV text; try CSV fallback if plain text
    const sample = buffer.subarray(0, 256).toString("utf8");
    if (!sample.includes("\u0000") && !/<html/i.test(sample)) {
      const csvRows = parseRowsFromBuffer(fileName, buffer);
      if (csvRows.length > 0) return csvRows;
    }
    throw new ApiError(
      "Invalid spreadsheet file. Please upload a valid .xlsx or .csv file.",
      400
    );
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as any);
  } catch {
    throw new ApiError(
      "Unable to read Excel workbook. Ensure the file is an unencrypted, valid .xlsx or .csv file.",
      400
    );
  }
  const ws = wb.worksheets[0];
  if (!ws) {
    throw new ApiError("No worksheet found in the uploaded Excel file.", 400);
  }
  const rows: string[][] = [];
  ws.eachRow((row) => {
    const vals = (row.values as any[]).slice(1).map((v) => extractCellText(v));
    if (vals.some(Boolean)) rows.push(vals);
  });
  return extractRowsFromMatrix(rows);
}

function parsePastedText(text: string): Array<{ regNo: string; name: string | null; dob: string | null; email: string | null; mobile: string | null }> {
  const out: Array<{ regNo: string; name: string | null; dob: string | null; email: string | null; mobile: string | null }> = [];
  const lines = String(text || "")
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    const parts = line.split(/[,\t;]+/).map((p) => p.trim());
    const reg = normalizeRegNo(parts[0]);
    if (!reg || /^(REG|ROLL|REGISTRATION|HTNO)/i.test(reg)) continue;
    out.push({
      regNo: reg,
      name: parts[1] || null,
      dob: parts[2] || null,
      email: parts[3] || null,
      mobile: parts[4] || null,
    });
  }
  return out;
}

async function resolveFacultyActor(userId: string, role: string, requestedFacultyId?: string) {
  const isHod = ["ADMIN", "SUPER_ADMIN"].includes(String(role || "").toUpperCase());
  if (isHod && requestedFacultyId) {
    const fm = await prisma.facultyMaster.findUnique({ where: { id: requestedFacultyId } });
    if (!fm) throw new ApiError("Selected faculty member not found", 404);
    return fm;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, fullName: true, facultyProfile: { select: { employeeId: true } } },
  });
  if (!user) throw new ApiError("User not found", 404);

  const or: any[] = [{ email: { equals: user.email, mode: "insensitive" } }];
  if (user.facultyProfile?.employeeId) or.push({ employeeId: user.facultyProfile.employeeId });
  const fm = await prisma.facultyMaster.findFirst({ where: { OR: or } });
  if (!fm) {
    throw new ApiError("Faculty master profile not linked to your account. Contact HOD.", 403);
  }
  return fm;
}

export async function previewFacultyAllocationMapping(params: {
  actorId: string;
  actorRole: string;
  inputType?: "file" | "paste";
  file?: { originalname: string; buffer: Buffer };
  pastedText?: string;
  academicYear: string;
  year: number;
  semester: number;
  department: string;
  subjectCode: string;
  subjectName?: string;
  section?: string;
  group?: string;
  facultyId?: string;
}) {
  if (!Number.isInteger(params.year) || params.year < 1 || params.year > 4) {
    throw new ApiError("Year must be between 1 and 4.", 400);
  }
  if (!Number.isInteger(params.semester) || params.semester < 1 || params.semester > 2) {
    throw new ApiError("Semester must be 1 or 2.", 400);
  }
  const faculty = await resolveFacultyActor(params.actorId, params.actorRole, params.facultyId);
  let rawItems: Array<{ regNo: string; name: string | null; dob: string | null; email: string | null; mobile: string | null }>;
  if (params.inputType === "paste") {
    rawItems = parsePastedText(params.pastedText || "");
  } else if (params.inputType === "file") {
    if (!params.file) {
      throw new ApiError("Please select an .xlsx, .xls, or .csv file to preview.", 400);
    }
    rawItems = await parseRowsAsync(params.file.originalname, params.file.buffer);
  } else {
    rawItems = params.file
      ? await parseRowsAsync(params.file.originalname, params.file.buffer)
      : parsePastedText(params.pastedText || "");
  }

  if (rawItems.length === 0) {
    throw new ApiError("No registration numbers found in the uploaded file or pasted list.", 400);
  }

  const subjectCode = String(params.subjectCode || "").trim().toUpperCase();
  if (!subjectCode) throw new ApiError("Laboratory subject code is required.", 400);

  const isHod = ["ADMIN", "SUPER_ADMIN"].includes(String(params.actorRole || "").toUpperCase());
  if (!isHod) {
    const allowedSubject = await prisma.labAllocation.findFirst({
      where: { facultyId: faculty.id, subjectCode, isActive: true },
      select: { id: true },
    });
    const anyFacultyAlloc = await prisma.labAllocation.count({
      where: { facultyId: faculty.id, isActive: true },
    });
    if (anyFacultyAlloc > 0 && !allowedSubject) {
      throw new ApiError(`You are not authorized to upload allocations for subject ${subjectCode}.`, 403);
    }
  }

  const regNos = rawItems.map((r) => r.regNo);
  const [masterMap, existingAllocs] = await Promise.all([
    lookupStudentsByRegNos(regNos),
    prisma.labAllocation.findMany({
      where: {
        isActive: true,
        subjectCode,
        year: params.year,
        semester: params.semester,
        student: { registrationNumber: { in: regNos } },
      },
      include: {
        student: { select: { registrationNumber: true } },
        faculty: { select: { id: true, fullName: true } },
      },
    }),
  ]);

  const allocByReg = new Map(
    existingAllocs.map((a) => [normalizeRegNo(a.student.registrationNumber), a])
  );
  const seenInFile = new Set<string>();
  const rows: AllocationUploadRow[] = [];

  rawItems.forEach((item, idx) => {
    const reg = item.regNo;
    if (seenInFile.has(reg)) {
      rows.push({
        rowNumber: idx + 1,
        registrationNumber: reg,
        uploadedName: item.name,
        officialName: masterMap.get(reg)?.fullName || null,
        officialDepartment: masterMap.get(reg)?.department || null,
        officialYear: masterMap.get(reg)?.year ?? null,
        officialSemester: masterMap.get(reg)?.semester ?? null,
        officialSection: masterMap.get(reg)?.section || null,
        officialGroup: masterMap.get(reg)?.group || null,
        status: "duplicate",
        reason: "Duplicate registration number in upload",
      });
      return;
    }
    seenInFile.add(reg);

    if (!/^[0-9A-Z]{5,20}$/.test(reg)) {
      rows.push({
        rowNumber: idx + 1,
        registrationNumber: reg,
        uploadedName: item.name,
        officialName: null,
        officialDepartment: null,
        officialYear: null,
        officialSemester: null,
        officialSection: null,
        officialGroup: null,
        status: "invalid",
        reason: "Invalid registration number format",
      });
      return;
    }

    const official = masterMap.get(reg);
    if (!official) {
      const parsedDob = item.dob ? normalizeDob(item.dob) : { iso: null, display: null, error: null };
      const hasValidDob = Boolean(parsedDob.iso && parsedDob.display);
      if (!isHod) {
        // Faculty cannot create new StudentMaster identities — route unmatched students to HOD!
        rows.push({
          rowNumber: idx + 1,
          registrationNumber: reg,
          uploadedName: item.name,
          officialName: null,
          officialDepartment: null,
          officialYear: null,
          officialSemester: null,
          officialSection: null,
          officialGroup: null,
          status: "not_found",
          reason: "Official student record not found. Contact HOD for student registration before mapping.",
        });
        return;
      }
      const hasName = Boolean(item.name && item.name.trim());
      const notes: string[] = [];
      if (!hasName) notes.push("PROFILE_INCOMPLETE");
      if (!hasValidDob) notes.push(item.dob ? `CREDENTIALS_PENDING (${parsedDob.error || "invalid DOB"})` : "CREDENTIALS_PENDING");
      rows.push({
        rowNumber: idx + 1,
        registrationNumber: reg,
        uploadedName: item.name,
        uploadedDob: hasValidDob ? parsedDob.display : null,
        uploadedEmail: item.email,
        uploadedMobile: item.mobile,
        credentialsPending: !hasValidDob,
        profileIncomplete: !hasName,
        officialName: item.name || null,
        officialDepartment: params.department || "CSE",
        officialYear: params.year,
        officialSemester: params.semester,
        officialSection: params.section ? params.section.toUpperCase() : null,
        officialGroup: params.group ? params.group.toUpperCase() : null,
        status: "new_student",
        reason: notes.length > 0
          ? `New student (${notes.join(" • ")}) — eligible for allocation`
          : "New student — ready to create & allocate",
      });
      return;
    }

    if (item.name && normalizeFullName(item.name) !== normalizeFullName(official.fullName)) {
      rows.push({
        rowNumber: idx + 1,
        registrationNumber: reg,
        uploadedName: item.name,
        officialName: official.fullName,
        officialDepartment: official.department,
        officialYear: official.year,
        officialSemester: official.semester,
        officialSection: official.section,
        officialGroup: official.group,
        status: "name_mismatch",
        reason: `Name mismatch: uploaded "${item.name}" vs official "${official.fullName}"`,
      });
      return;
    }

    if (official.year !== params.year || official.semester !== params.semester) {
      rows.push({
        rowNumber: idx + 1,
        registrationNumber: reg,
        uploadedName: item.name,
        officialName: official.fullName,
        officialDepartment: official.department,
        officialYear: official.year,
        officialSemester: official.semester,
        officialSection: params.section || official.section,
        officialGroup: params.group || official.group,
        status: "academic_mismatch",
        reason: `Student enrolled in Year ${official.year} Sem ${official.semester}, expected Year ${params.year} Sem ${params.semester}`,
      });
      return;
    }

    const existing = allocByReg.get(reg);
    if (existing) {
      const reqSec = params.section ? params.section.trim().toUpperCase() : "";
      const reqGrp = params.group ? params.group.trim().toUpperCase() : "";
      const diffSecGrp =
        (reqSec && String(existing.section || "").toUpperCase() !== reqSec) ||
        (reqGrp && String(existing.group || "").toUpperCase() !== reqGrp);
      if (existing.facultyId === faculty.id && !diffSecGrp) {
        rows.push({
          rowNumber: idx + 1,
          registrationNumber: reg,
          uploadedName: item.name,
          officialName: official.fullName,
          officialDepartment: official.department,
          officialYear: official.year,
          officialSemester: official.semester,
          officialSection: existing.section || official.section,
          officialGroup: existing.group || official.group,
          status: "already_allocated",
          reason: `Already allocated to ${existing.faculty.fullName} for ${subjectCode} (Sec ${existing.section || "-"} / Grp ${existing.group})`,
          existingFacultyName: existing.faculty.fullName,
        });
      } else {
        rows.push({
          rowNumber: idx + 1,
          registrationNumber: reg,
          uploadedName: item.name,
          officialName: official.fullName,
          officialDepartment: official.department,
          officialYear: official.year,
          officialSemester: official.semester,
          officialSection: existing.section || official.section,
          officialGroup: existing.group || official.group,
          status: "faculty_conflict",
          reason: existing.facultyId === faculty.id
            ? `Same-subject section/group change: currently Sec ${existing.section || "-"} Grp ${existing.group}, selected Sec ${reqSec || "-"} Grp ${reqGrp || "-"}`
            : `Conflict: currently assigned to ${existing.faculty.fullName} (Sec ${existing.section || "-"} Grp ${existing.group}) — requires HOD reassignment`,
          existingFacultyName: existing.faculty.fullName,
        });
      }
      return;
    }

    rows.push({
      rowNumber: idx + 1,
      registrationNumber: reg,
      uploadedName: item.name,
      officialName: official.fullName,
      officialDepartment: official.department,
      officialYear: official.year,
      officialSemester: official.semester,
      officialSection: params.section ? params.section.toUpperCase() : official.section,
      officialGroup: params.group ? params.group.toUpperCase() : official.group,
      status: "valid",
      reason: null,
    });
  });

  const newStudentCount = rows.filter((r) => r.status === "new_student").length;
  const validCount = rows.filter((r) => r.status === "valid").length;
  const existingStudentCount = rows.filter((r) =>
    r.status === "valid" ||
    r.status === "already_allocated" ||
    r.status === "faculty_conflict" ||
    r.status === "name_mismatch" ||
    r.status === "academic_mismatch"
  ).length;

  return {
    faculty: { id: faculty.id, fullName: faculty.fullName, employeeId: faculty.employeeId },
    summary: {
      totalRows: rows.length,
      newStudentCount,
      existingStudentCount,
      validCount,
      readyForAllocationCount: validCount + newStudentCount,
      credentialsPendingCount: rows.filter((r) => r.status === "new_student" && r.credentialsPending).length,
      nameMismatchCount: rows.filter((r) => r.status === "name_mismatch").length,
      missingCredentialsCount: rows.filter((r) => r.status === "missing_credentials").length,
      notFoundCount: rows.filter((r) => r.status === "not_found").length,
      duplicateCount: rows.filter((r) => r.status === "duplicate").length,
      alreadyAllocatedCount: rows.filter((r) => r.status === "already_allocated").length,
      conflictCount: rows.filter((r) => r.status === "faculty_conflict").length,
      academicMismatchCount: rows.filter((r) => r.status === "academic_mismatch").length,
      invalidCount: rows.filter((r) => r.status === "invalid").length,
    },
    rows,
  };
}

export async function confirmFacultyAllocationMapping(params: {
  actorId: string;
  actorRole: string;
  registrationNumbers: string[];
  newStudents?: Array<{ registrationNumber: string; fullName?: string; dateOfBirth?: string; email?: string; mobileNumber?: string }>;
  academicYear: string;
  year: number;
  semester: number;
  subjectCode: string;
  subjectName?: string;
  section?: string;
  group?: string;
  facultyId?: string;
  allowReassign?: boolean;
}) {
  const isHod = ["ADMIN", "SUPER_ADMIN"].includes(String(params.actorRole || "").toUpperCase());
  if (params.allowReassign && !isHod) {
    throw new ApiError("Only HOD can reassign conflicting faculty allocations.", 403);
  }

  const faculty = await resolveFacultyActor(params.actorId, params.actorRole, params.facultyId);
  const subjectCode = String(params.subjectCode || "").trim().toUpperCase();
  const subjectName =
    String(params.subjectName || "").trim() ||
    (subjectCode === "ML" ? "Machine Learning Lab" : subjectCode === "CNS" ? "Cryptography & Network Security Lab" : `${subjectCode} Lab`);
  const newStudentList = Array.isArray(params.newStudents) ? params.newStudents : [];
  const cleanRegs = Array.from(
    new Set([
      ...(params.registrationNumbers || []).map(normalizeRegNo),
      ...newStudentList.map((s) => normalizeRegNo(s.registrationNumber)),
    ].filter((r) => /^[0-9A-Z]{5,20}$/.test(r)))
  );
  if (cleanRegs.length === 0) throw new ApiError("No valid registration numbers selected for allocation.", 400);

  const newMetaByReg = new Map<string, { fullName?: string; dateOfBirth?: string; email?: string; mobileNumber?: string }>();
  for (const ns of newStudentList) {
    const reg = normalizeRegNo(ns.registrationNumber);
    if (reg) newMetaByReg.set(reg, ns);
  }

  const existingMasterStudents = await prisma.studentMaster.findMany({
    where: { registrationNumber: { in: cleanRegs } },
  });
  const studentByReg = new Map(existingMasterStudents.map((s) => [normalizeRegNo(s.registrationNumber), s]));

  const preparedNewStudents: Array<{
    reg: string;
    fullName: string;
    dobHash: string | null;
    dobConfigured: boolean;
    profileCompleted: boolean;
    email?: string;
    mobileNumber?: string;
  }> = [];

  for (const reg of cleanRegs) {
    if (studentByReg.has(reg)) continue;
    if (!isHod) continue; // Faculty cannot create unauthorized student identities!
    const ns = newMetaByReg.get(reg);
    const fullName = String(ns?.fullName || "").trim() || reg;
    const hasRealName = Boolean(ns?.fullName && ns.fullName.trim());
    const parsedDob = ns?.dateOfBirth ? normalizeDob(String(ns.dateOfBirth)) : { iso: null, display: null };
    const dobHash = parsedDob.iso ? await argon2.hash(parsedDob.iso + env.DOB_PEPPER) : null;
    preparedNewStudents.push({
      reg,
      fullName,
      dobHash,
      dobConfigured: Boolean(dobHash),
      profileCompleted: Boolean(hasRealName && dobHash),
      email: ns?.email ? String(ns.email).trim() : undefined,
      mobileNumber: ns?.mobileNumber ? String(ns.mobileNumber).trim() : undefined,
    });
  }

  const batchId = `alloc-${crypto.randomBytes(6).toString("hex")}`;
  const sharedDisabledHash =
    preparedNewStudents.length > 0 ? await argon2.hash("disabled-dob-auth-student") : "";

  const result = await prisma.$transaction(
    async (tx) => {
      let studentsCreated = 0;
      const toCreateMaster = preparedNewStudents.filter((pns) => !studentByReg.has(pns.reg));
      if (toCreateMaster.length > 0) {
        const secUpper = params.section ? params.section.toUpperCase() : null;
        const grpVal = ((params.group || "A").toUpperCase() === "B" ? "B" : "A") as AllocationGroup;
        const acadYear = params.academicYear || "2026-2027";
        const yr = params.year || 3;
        const sem = params.semester || 2;

        const masterRes = await tx.studentMaster.createMany({
          data: toCreateMaster.map((pns) => ({
            registrationNumber: pns.reg,
            fullName: pns.fullName,
            department: "CSE",
            academicYear: acadYear,
            batch: acadYear,
            year: yr,
            semester: sem,
            section: secUpper,
            group: grpVal,
            dobHash: pns.dobHash,
            dobConfigured: pns.dobConfigured,
            profileCompleted: pns.profileCompleted,
            email: pns.email || null,
            mobileNumber: pns.mobileNumber || null,
            isActive: true,
          })),
          skipDuplicates: true,
        });
        studentsCreated = masterRes.count;

        const createdMasters = await tx.studentMaster.findMany({
          where: { registrationNumber: { in: toCreateMaster.map((p) => p.reg) } },
        });
        for (const m of createdMasters) {
          studentByReg.set(normalizeRegNo(m.registrationNumber), m);
        }

        const existingUsers = await tx.user.findMany({
          where: { registrationNumber: { in: toCreateMaster.map((p) => p.reg) } },
          select: { registrationNumber: true },
        });
        const existingUserRegs = new Set(existingUsers.map((u) => normalizeRegNo(u.registrationNumber)));
        const usersToCreate = toCreateMaster
          .filter((p) => !existingUserRegs.has(p.reg))
          .map((p) => ({
            email: p.email || `${p.reg.toLowerCase()}@college.edu`,
            passwordHash: sharedDisabledHash,
            fullName: p.fullName,
            registrationNumber: p.reg,
            department: "CSE",
            year: yr,
            semester: sem,
            section: secUpper,
            role: "STUDENT" as const,
            status: "ACTIVE" as const,
            emailVerified: false,
          }));
        if (usersToCreate.length > 0) {
          await tx.user.createMany({ data: usersToCreate, skipDuplicates: true });
        }

        const studentUsersForProfile = await tx.user.findMany({
          where: { registrationNumber: { in: toCreateMaster.map((p) => p.reg) }, role: "STUDENT" },
          select: { id: true, registrationNumber: true },
        });
        const existingProfiles = await tx.studentProfile.findMany({
          where: { userId: { in: studentUsersForProfile.map((u) => u.id) } },
          select: { userId: true },
        });
        const hasProfileIds = new Set(existingProfiles.map((p) => p.userId));
        const profilesToCreate = studentUsersForProfile
          .filter((u) => !hasProfileIds.has(u.id))
          .map((u) => ({
            userId: u.id,
            registrationNumber: u.registrationNumber,
            rollNumber: u.registrationNumber,
            batch: acadYear,
            isActive: true,
          }));
        if (profilesToCreate.length > 0) {
          await tx.studentProfile.createMany({ data: profilesToCreate, skipDuplicates: true });
        }
      }

      const targetStudents = cleanRegs
        .map((reg) => studentByReg.get(reg))
        .filter((s): s is NonNullable<typeof s> => Boolean(s));
      const targetStudentIds = targetStudents.map((s) => s.id);
      const acadYear = params.academicYear || "2026-2027";
      const yr = params.year || 3;
      const sem = params.semester || 2;

      const existingAllocs = targetStudentIds.length > 0
        ? await tx.labAllocation.findMany({
            where: {
              studentId: { in: targetStudentIds },
              subjectCode,
              academicYear: acadYear,
              year: yr,
              semester: sem,
              isActive: true,
            },
          })
        : [];
      const existingByStudentId = new Map(existingAllocs.map((a) => [a.studentId, a]));

      let created = 0;
      let reassigned = 0;
      const reassignIds: string[] = [];
      const allocsToCreate: Array<{
        studentId: string;
        facultyId: string;
        subjectCode: string;
        subjectName: string;
        group: AllocationGroup;
        section: string;
        academicYear: string;
        batch: string;
        year: number;
        semester: number;
        isActive: boolean;
      }> = [];

      const reqSecUpper = params.section ? params.section.trim().toUpperCase() : "";
      const reqGrpVal: AllocationGroup =
        String(params.group || "A").toUpperCase() === "B" ? "B" : "A";

      for (const stu of targetStudents) {
        const existing = existingByStudentId.get(stu.id);
        if (existing) {
          const diffAlloc =
            existing.facultyId !== faculty.id ||
            (reqSecUpper && String(existing.section || "").toUpperCase() !== reqSecUpper) ||
            (params.group && String(existing.group || "").toUpperCase() !== reqGrpVal);
          if (diffAlloc && params.allowReassign && isHod) {
            reassignIds.push(existing.id);
          }
          continue;
        }
        const grp: AllocationGroup = params.group
          ? reqGrpVal
          : String(stu.group || "A").toUpperCase() === "B"
          ? "B"
          : "A";
        allocsToCreate.push({
          studentId: stu.id,
          facultyId: faculty.id,
          subjectCode,
          subjectName,
          group: grp,
          section: reqSecUpper || "UNVERIFIED",
          academicYear: acadYear,
          batch: stu.batch || acadYear,
          year: yr,
          semester: sem,
          uploadBatchId: batchId,
          allocatedBy: params.actorId,
          status: reqSecUpper ? "ACTIVE" : "NEEDS_VERIFICATION",
          isActive: true,
        } as any);
      }

      if (reassignIds.length > 0) {
        const r = await tx.labAllocation.updateMany({
          where: { id: { in: reassignIds } },
          data: {
            facultyId: faculty.id,
            uploadBatchId: batchId,
            allocatedBy: params.actorId,
            ...(reqSecUpper ? { section: reqSecUpper, status: "ACTIVE" } : {}),
            ...(params.group ? { group: reqGrpVal } : {}),
          },
        });
        reassigned = r.count;
      }

      if (allocsToCreate.length > 0) {
        const c = await tx.labAllocation.createMany({ data: allocsToCreate, skipDuplicates: true });
        created = c.count;
      }

      // Immutable per-student allocation audit trail
      const auditRows = targetStudents
        .map((stu) => {
          const prev = existingByStudentId.get(stu.id);
          if (prev && !reassignIds.includes(prev.id)) return null;
          return {
            allocationId: prev?.id || null,
            studentMasterId: stu.id,
            registrationNumber: stu.registrationNumber,
            subjectCode,
            action: prev ? "BULK_REASSIGNED" : "CREATED",
            previousSection: prev?.section || null,
            newSection: reqSecUpper || prev?.section || "UNVERIFIED",
            previousGroup: prev?.group || null,
            newGroup: params.group ? reqGrpVal : prev?.group || null,
            previousFacultyId: prev?.facultyId || null,
            newFacultyId: faculty.id,
            uploadBatchId: batchId,
            reason: prev ? "Authorized HOD reassignment via batch upload" : "Initial subject-specific allocation upload",
            actorId: params.actorId,
            actorRole: params.actorRole,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      if (auditRows.length > 0) {
        await tx.allocationAuditLog.createMany({ data: auditRows }).catch(() => {});
      }

      await tx.auditLog.create({
        data: {
          actorId: params.actorId,
          action: "FACULTY_ALLOCATION_BATCH_IMPORTED",
          resource: "LabAllocation",
          resourceId: batchId,
          details: {
            batchId,
            facultyId: faculty.id,
            facultyName: faculty.fullName,
            subjectCode,
            studentsCreated,
            created,
            reassigned,
          } as any,
        },
      });

      return { batchId, studentsCreated, created, reassigned };
    },
    { maxWait: 10000, timeout: 60000 }
  );

  await Promise.all([
    invalidateCachePrefix("leaderboard:").catch(() => {}),
    invalidateCachePrefix("hod:").catch(() => {}),
    invalidateCachePrefix("faculty:").catch(() => {}),
    invalidateCachePrefix("student:").catch(() => {}),
    invalidateCachePrefix("placement:").catch(() => {}),
  ]);
  triggerPlacementRecalc("allocation_changed", { subjectCode, batchId });
  return result;
}

export async function getConsolidatedMappingOverview() {
  const [masterHealth, totalStudents, totalAllocs, bySubject, byYear, faculties, recentBatches] =
    await Promise.all([
      getStudentMasterHealth(),
      prisma.studentMaster.count({ where: { isActive: true } }),
      prisma.labAllocation.count({ where: { isActive: true } }),
      prisma.labAllocation.groupBy({
        by: ["subjectCode", "subjectName"],
        where: { isActive: true },
        _count: { _all: true },
      }),
      prisma.studentMaster.groupBy({
        by: ["year", "semester"],
        where: { isActive: true },
        _count: { _all: true },
        orderBy: [{ year: "asc" }, { semester: "asc" }],
      }),
      prisma.facultyMaster.findMany({
        where: { isActive: true },
        select: {
          id: true,
          employeeId: true,
          fullName: true,
          department: true,
          _count: { select: { allocations: { where: { isActive: true } } } },
        },
        orderBy: { fullName: "asc" },
      }),
      prisma.auditLog.findMany({
        where: { action: "FACULTY_ALLOCATION_BATCH_IMPORTED" },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { id: true, resourceId: true, details: true, createdAt: true },
      }),
    ]);

  const unallocated = await prisma.studentMaster.findMany({
    where: { isActive: true, allocations: { none: { isActive: true } } },
    select: { registrationNumber: true, fullName: true, year: true, semester: true, section: true, group: true },
    take: 50,
    orderBy: { registrationNumber: "asc" },
  });

  return {
    masterHealth,
    totalStudents,
    totalAllocations: totalAllocs,
    bySubject: bySubject.map((s) => ({ subjectCode: s.subjectCode, subjectName: s.subjectName, count: s._count._all })),
    byYear: byYear.map((y) => ({ year: y.year, semester: y.semester, count: y._count._all })),
    facultyWorkload: faculties.map((f) => ({
      id: f.id,
      employeeId: f.employeeId,
      fullName: f.fullName,
      department: f.department || "CSE",
      assignedCount: f._count.allocations,
    })),
    unallocatedStudents: unallocated,
    recentBatches,
  };
}

export async function rollbackAllocationBatch(batchId: string, actorId: string) {
  const log = await prisma.auditLog.findFirst({
    where: { action: "FACULTY_ALLOCATION_BATCH_IMPORTED", resourceId: batchId },
  });
  if (!log) throw new ApiError("Allocation batch not found", 404);
  const createdIds = Array.isArray((log.details as any)?.createdIds)
    ? ((log.details as any).createdIds as string[])
    : [];
  if (createdIds.length === 0) return { removed: 0 };

  const del = await prisma.$transaction(async (tx) => {
    const res = await tx.labAllocation.deleteMany({ where: { id: { in: createdIds } } });
    await tx.auditLog.create({
      data: {
        actorId,
        action: "ALLOCATION_BATCH_ROLLED_BACK",
        resource: "LabAllocation",
        resourceId: batchId,
        details: { removed: res.count } as any,
      },
    });
    return { removed: res.count };
  });
  await invalidateCachePrefix("leaderboard:").catch(() => {});
  return del;
}

/**
 * Canonical Date Normalization Utility
 * Standardizes all DOB inputs across Excel/CSV imports and student authentication
 * to canonical ISO format: YYYY-MM-DD.
 */

export interface ParsedDateResult {
  iso: string | null; // YYYY-MM-DD
  display: string | null; // DD/MM/YYYY
  date: Date | null;
  ambiguous: boolean;
  error: string | null;
}

export function parseExcelSerialDate(serial: number, is1904 = false): Date {
  // Excel 1900 epoch: 1899-12-30 UTC; Excel 1904 (Mac) epoch: 1904-01-01 UTC
  const epoch = is1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(epoch + Math.round(serial) * 86400000);
}

export function normalizeRegistrationNumber(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, "")
    .trim()
    .toUpperCase();
}

function formatUtcIso(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatUtcDisplay(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${day}/${m}/${y}`;
}

export function isFutureDate(d: Date): boolean {
  const today = new Date();
  today.setUTCHours(23, 59, 59, 999);
  return d.getTime() > today.getTime();
}

function isValidCalendarDate(year: number, month: number, day: number): Date | null {
  if (year < 1950 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return d;
}

/**
 * Normalizes a DOB value from Excel serial, Date object, YYYY-MM-DD, DD/MM/YYYY, or DD-MM-YYYY
 * into canonical YYYY-MM-DD.
 */
export function normalizeDob(input: unknown): ParsedDateResult {
  if (input === null || input === undefined || input === "") {
    return { iso: null, display: null, date: null, ambiguous: false, error: "Date of birth is required" };
  }

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) {
      return { iso: null, display: null, date: null, ambiguous: false, error: "Invalid date value" };
    }
    const d = new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
    if (isFutureDate(d)) {
      return { iso: null, display: null, date: null, ambiguous: false, error: "Date of birth cannot be in the future" };
    }
    return { iso: formatUtcIso(d), display: formatUtcDisplay(d), date: d, ambiguous: false, error: null };
  }

  if (typeof input === "number" && Number.isFinite(input)) {
    const d = parseExcelSerialDate(input);
    if (Number.isNaN(d.getTime())) {
      return { iso: null, display: null, date: null, ambiguous: false, error: "Invalid Excel serial date" };
    }
    if (isFutureDate(d)) {
      return { iso: null, display: null, date: null, ambiguous: false, error: "Date of birth cannot be in the future" };
    }
    return { iso: formatUtcIso(d), display: formatUtcDisplay(d), date: d, ambiguous: false, error: null };
  }

  const str = String(input)
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, "")
    .trim();
  if (!str) {
    return { iso: null, display: null, date: null, ambiguous: false, error: "Date of birth is required" };
  }

  // 1. ISO YYYY-MM-DD (or YYYY/MM/DD)
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const d = isValidCalendarDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (!d) {
      return { iso: null, display: null, date: null, ambiguous: false, error: "Invalid calendar date" };
    }
    if (isFutureDate(d)) {
      return { iso: null, display: null, date: null, ambiguous: false, error: "Date of birth cannot be in the future" };
    }
    return { iso: formatUtcIso(d), display: formatUtcDisplay(d), date: d, ambiguous: false, error: null };
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY (Indian standard)
  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);

    const d = isValidCalendarDate(year, second, first);
    if (d) {
      if (isFutureDate(d)) {
        return { iso: null, display: null, date: null, ambiguous: false, error: "Date of birth cannot be in the future" };
      }
      return { iso: formatUtcIso(d), display: formatUtcDisplay(d), date: d, ambiguous: false, error: null };
    }

    // If DD/MM failed because second > 12 and first <= 12, flag as ambiguous MM/DD/YYYY
    const mdy = isValidCalendarDate(year, first, second);
    if (mdy) {
      return {
        iso: null,
        display: null,
        date: null,
        ambiguous: true,
        error: "Ambiguous date format (looks like MM/DD/YYYY instead of DD/MM/YYYY)",
      };
    }

    return { iso: null, display: null, date: null, ambiguous: false, error: "Invalid calendar date" };
  }

  return { iso: null, display: null, date: null, ambiguous: false, error: "Unsupported date format. Use DD/MM/YYYY or YYYY-MM-DD" };
}

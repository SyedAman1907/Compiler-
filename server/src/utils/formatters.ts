const HONORIFIC_RE = /^(?:Dr|Mr|Mrs|Ms|Prof)\.?\s+/i;

/**
 * Formats a faculty name consistently without duplicate honorific prefixes
 * (e.g. prevents "Dr. Dr. S. Rao" or "Ms. Ms. P. Nair").
 */
export function formatFacultyName(title?: string | null, fullName?: string | null): string {
  let cleanName = String(fullName || "").trim().replace(/\s+/g, " ");
  // Collapse accidentally doubled honorifics inside fullName itself
  while (/^(?:Dr|Mr|Mrs|Ms|Prof)\.?\s+(?:Dr|Mr|Mrs|Ms|Prof)\.?\s+/i.test(cleanName)) {
    cleanName = cleanName.replace(HONORIFIC_RE, "").trim();
  }
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) return cleanName;
  if (HONORIFIC_RE.test(cleanName)) {
    return cleanName;
  }
  return `${cleanTitle} ${cleanName}`.trim();
}

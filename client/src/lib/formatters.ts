const HONORIFIC_RE = /^(?:Dr|Mr|Mrs|Ms|Prof)\.?\s+/i;

export function formatFacultyName(title?: string | null, fullName?: string | null): string {
  let cleanName = String(fullName || "").trim().replace(/\s+/g, " ");
  while (/^(?:Dr|Mr|Mrs|Ms|Prof)\.?\s+(?:Dr|Mr|Mrs|Ms|Prof)\.?\s+/i.test(cleanName)) {
    cleanName = cleanName.replace(HONORIFIC_RE, "").trim();
  }
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) return cleanName;
  if (HONORIFIC_RE.test(cleanName)) return cleanName;
  return `${cleanTitle} ${cleanName}`.trim();
}

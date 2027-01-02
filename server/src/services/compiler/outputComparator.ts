import { SubmissionStatus } from "@prisma/client";

/**
 * Shared, strict output normalization and comparison engine used by BOTH
 * Run (dry-run samples) and Submit (full hidden judging) across ML, CNS,
 * practice, battle, and contest questions.
 *
 * Design guarantees:
 * - Normalizes Windows (\r\n) and old Mac (\r) line endings to \n.
 * - Trims trailing whitespace per line and trailing/leading blank lines.
 * - Does NOT globally ignore spelling, capitalization, or wrong values.
 * - Supports safe, non-eval Python literal parsing ONLY when STRUCTURED mode
 *   is explicitly configured.
 */

export function normalizeLineEndings(s: string | null | undefined): string {
  return (s || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export function normalizeOutput(s: string | null | undefined): string {
  const lines = normalizeLineEndings(s)
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""));
  // Trim leading and trailing completely empty lines while keeping internal blank lines
  while (lines.length > 0 && lines[0] === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n").trimEnd();
}

export function normalizeStdin(s: string | null | undefined): string {
  return normalizeLineEndings(s);
}

function canonicalValue(val: any): string {
  if (val === null || val === undefined) return "null";
  if (typeof val === "number") return Number.isFinite(val) ? JSON.stringify(val) : String(val);
  if (typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(canonicalValue).join(",")}]`;
  const keys = Object.keys(val).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalValue(val[k])}`).join(",")}}`;
}

/**
 * Safe recursive-descent parser supporting JSON AND Python literals
 * (single-quoted strings, tuples, lists, dicts, True, False, None, numbers).
 * Never uses eval() or Function().
 */
export function parseStructuredLiteral(raw: string): { ok: true; value: any } | { ok: false } {
  const text = raw.trim();
  if (!text) return { ok: false };

  // Fast path for valid JSON
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    // Fall through to safe Python literal parser
  }

  let i = 0;
  const n = text.length;
  const skipWs = () => {
    while (i < n && /\s/.test(text[i])) i++;
  };

  const parseString = (quote: string): string => {
    i++; // consume opening quote
    let out = "";
    while (i < n) {
      const ch = text[i++];
      if (ch === "\\") {
        if (i >= n) throw new Error("Unterminated escape");
        const esc = text[i++];
        if (esc === "n") out += "\n";
        else if (esc === "t") out += "\t";
        else if (esc === "r") out += "\r";
        else out += esc;
      } else if (ch === quote) {
        return out;
      } else {
        out += ch;
      }
    }
    throw new Error("Unterminated string");
  };

  const parseSequence = (closeChar: string): any[] => {
    i++; // consume opening bracket/paren
    const items: any[] = [];
    skipWs();
    if (i < n && text[i] === closeChar) {
      i++;
      return items;
    }
    while (i < n) {
      items.push(parseVal());
      skipWs();
      if (text[i] === ",") {
        i++;
        skipWs();
        if (i < n && text[i] === closeChar) {
          i++;
          return items;
        }
        continue;
      }
      if (text[i] === closeChar) {
        i++;
        return items;
      }
      throw new Error("Expected comma or closing bracket");
    }
    throw new Error("Unterminated sequence");
  };

  const parseDict = (): Record<string, any> => {
    i++; // consume '{'
    const obj: Record<string, any> = {};
    skipWs();
    if (i < n && text[i] === "}") {
      i++;
      return obj;
    }
    while (i < n) {
      const key = parseVal();
      if (typeof key !== "string" && typeof key !== "number" && typeof key !== "boolean") {
        throw new Error("Unsupported dict key");
      }
      skipWs();
      if (text[i] !== ":") throw new Error("Expected colon");
      i++;
      obj[String(key)] = parseVal();
      skipWs();
      if (text[i] === ",") {
        i++;
        skipWs();
        if (i < n && text[i] === "}") {
          i++;
          return obj;
        }
        continue;
      }
      if (text[i] === "}") {
        i++;
        return obj;
      }
      throw new Error("Expected comma or closing brace");
    }
    throw new Error("Unterminated dict");
  };

  const parseVal = (): any => {
    skipWs();
    if (i >= n) throw new Error("Unexpected end");
    const ch = text[i];
    if (ch === "'" || ch === '"') return parseString(ch);
    if (ch === "[") return parseSequence("]");
    if (ch === "(") return parseSequence(")");
    if (ch === "{") return parseDict();

    if (text.startsWith("True", i) && !/[A-Za-z0-9_]/.test(text[i + 4] || "")) {
      i += 4;
      return true;
    }
    if (text.startsWith("False", i) && !/[A-Za-z0-9_]/.test(text[i + 5] || "")) {
      i += 5;
      return false;
    }
    if (text.startsWith("None", i) && !/[A-Za-z0-9_]/.test(text[i + 4] || "")) {
      i += 4;
      return null;
    }

    const numMatch = text.slice(i).match(/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (numMatch) {
      i += numMatch[0].length;
      return Number(numMatch[0]);
    }
    throw new Error("Unexpected token");
  };

  try {
    const value = parseVal();
    skipWs();
    if (i !== n) return { ok: false };
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}

export function compareOutputs(
  actualRaw: string,
  expectedRaw: string,
  evaluationMethod = "EXACT",
  tolerance = 0.01
): boolean {
  const mode = String(evaluationMethod || "EXACT").toUpperCase();
  const actual = normalizeOutput(actualRaw);
  const expected = normalizeOutput(expectedRaw);
  if (actual === expected) return true;

  // Strict modes preserve spelling, capitalization, spacing, and exact literal values
  if (mode === "EXACT" || mode === "STRICT" || mode === "PROMPT_AWARE") {
    return false;
  }

  if (mode === "WHITESPACE_NORMALIZED") {
    const normWs = (s: string) => s.replace(/\s+/g, " ").trim();
    return normWs(actual) === normWs(expected);
  }

  if (mode === "UNORDERED") {
    const sortLines = (s: string) =>
      s
        .split("\n")
        .map((l) => l.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .sort()
        .join("\n");
    return sortLines(actual) === sortLines(expected);
  }

  if (mode === "STRUCTURED") {
    // Direct JSON or Python literal comparison
    const aParsed = parseStructuredLiteral(actual);
    const eParsed = parseStructuredLiteral(expected);
    if (aParsed.ok && eParsed.ok) {
      return canonicalValue(aParsed.value) === canonicalValue(eParsed.value);
    }
    // Also support labeled single-line outputs like: "Final Hypothesis: ['Sunny', 'Warm', '?', '?']"
    // ONLY when the exact label prefix matches identically (spelling + capitalization preserved!)
    const colonIdxA = actual.indexOf(":");
    const colonIdxE = expected.indexOf(":");
    if (colonIdxA > 0 && colonIdxE > 0) {
      const labelA = actual.slice(0, colonIdxA).trimEnd();
      const labelE = expected.slice(0, colonIdxE).trimEnd();
      if (labelA === labelE) {
        const valA = parseStructuredLiteral(actual.slice(colonIdxA + 1));
        const valE = parseStructuredLiteral(expected.slice(colonIdxE + 1));
        if (valA.ok && valE.ok) {
          return canonicalValue(valA.value) === canonicalValue(valE.value);
        }
      }
    }
    return false;
  }

  // NUMERIC_TOLERANCE / ML_METRIC:
  // Compare numeric tokens within tolerance while requiring IDENTICAL non-numeric text/structure.
  const numRe = /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi;
  const actualNums = (actual.match(numRe) || []).map(Number);
  const expectedNums = (expected.match(numRe) || []).map(Number);
  if (expectedNums.length > 0 && actualNums.length === expectedNums.length) {
    const allClose = expectedNums.every(
      (expVal, idx) =>
        Number.isFinite(actualNums[idx]) && Math.abs(actualNums[idx] - expVal) <= tolerance
    );
    if (allClose) {
      const actualNonNum = actual.replace(numRe, "#").replace(/\s+/g, " ").trim();
      const expectedNonNum = expected.replace(numRe, "#").replace(/\s+/g, " ").trim();
      if (actualNonNum === expectedNonNum) return true;
    }
  }
  return false;
}

export function classifyErrorCategory(status: SubmissionStatus | string): string | null {
  switch (String(status || "").toUpperCase()) {
    case SubmissionStatus.ACCEPTED:
    case SubmissionStatus.QUEUED:
    case SubmissionStatus.PROCESSING:
      return null;
    case SubmissionStatus.COMPILATION_ERROR:
      return "COMPILATION_ERROR";
    case SubmissionStatus.RUNTIME_ERROR:
      return "RUNTIME_ERROR";
    case SubmissionStatus.TIME_LIMIT_EXCEEDED:
      return "TIME_LIMIT_EXCEEDED";
    case SubmissionStatus.MEMORY_LIMIT_EXCEEDED:
      return "MEMORY_LIMIT_EXCEEDED";
    case SubmissionStatus.SYSTEM_ERROR:
      return "INFRASTRUCTURE_ERROR";
    case SubmissionStatus.WRONG_ANSWER:
    default:
      return "WRONG_ANSWER";
  }
}

export function summarizeTestBreakdown(
  testResults: Array<{
    passed: boolean;
    status: SubmissionStatus | string;
    isHidden?: boolean;
    testCase?: { isHidden?: boolean | null } | null;
  }>
) {
  let publicPassed = 0;
  let publicTotal = 0;
  let hiddenPassed = 0;
  let hiddenTotal = 0;
  for (const tr of testResults) {
    const hidden = Boolean(tr.isHidden ?? tr.testCase?.isHidden);
    if (hidden) {
      hiddenTotal += 1;
      if (tr.passed) hiddenPassed += 1;
    } else {
      publicTotal += 1;
      if (tr.passed) publicPassed += 1;
    }
  }
  return {
    publicPassed,
    publicTotal,
    hiddenPassed,
    hiddenTotal,
    totalPassed: publicPassed + hiddenPassed,
    totalCases: publicTotal + hiddenTotal,
  };
}

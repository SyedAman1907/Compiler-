import { prisma } from "../lib/prisma";

const KEYWORDS = new Set([
  "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "return",
  "int", "float", "double", "char", "void", "bool", "boolean", "string", "str", "var", "let", "const",
  "public", "private", "protected", "static", "class", "struct", "import", "from", "include",
  "def", "lambda", "try", "except", "catch", "finally", "throw", "raise", "new", "function",
  "async", "await", "print", "printf", "scanf", "cin", "cout", "main", "using", "namespace",
]);

function normalizeAndTokenize(code: string, starterCode?: string | null): string[] {
  let text = code || "";
  if (starterCode && starterCode.trim().length > 10) {
    text = text.replace(starterCode.trim(), " ");
  }
  // Strip single-line and multi-line comments
  text = text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/.*/g, " ")
    .replace(/#.*/g, " ")
    .replace(/(['"`])(?:\\.|(?!\1).)*\1/g, " STR ");

  const rawTokens = text.match(/[A-Za-z_]\w*|\d+(?:\.\d+)?|[+\-*/%=<>!&|^~]+|[(){}[\];,.:]/g) || [];
  return rawTokens.map((tok) => {
    if (/^\d/.test(tok)) return "NUM";
    if (/^[A-Za-z_]/.test(tok)) {
      return KEYWORDS.has(tok) ? tok : "ID";
    }
    return tok;
  });
}

function buildShingles(tokens: string[], k = 5): Set<string> {
  const shingles = new Set<string>();
  if (tokens.length < k) {
    if (tokens.length > 0) shingles.add(tokens.join(" "));
    return shingles;
  }
  for (let i = 0; i <= tokens.length - k; i++) {
    shingles.add(tokens.slice(i, i + k).join(" "));
  }
  return shingles;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : Math.round((intersection / union) * 1000) / 10;
}

export async function analyzeSubmissionSimilarity(questionOrProblemId: string) {
  const subs = await prisma.submission.findMany({
    where: {
      OR: [{ questionId: questionOrProblemId }, { problemId: questionOrProblemId }],
    },
    orderBy: { submittedAt: "desc" },
    take: 150,
    select: {
      id: true,
      userId: true,
      language: true,
      code: true,
      submittedAt: true,
      user: { select: { fullName: true, registrationNumber: true } },
    },
  });

  // Keep latest submission per student
  const latestByUser = new Map<string, (typeof subs)[number]>();
  for (const s of subs) {
    if (!latestByUser.has(s.userId)) {
      latestByUser.set(s.userId, s);
    }
  }
  const uniqueSubs = Array.from(latestByUser.values());
  const shinglesBySub = new Map<string, Set<string>>();
  for (const s of uniqueSubs) {
    shinglesBySub.set(s.id, buildShingles(normalizeAndTokenize(s.code)));
  }

  const pairs: Array<{
    studentA: { registrationNumber: string | null; fullName: string; submissionId: string };
    studentB: { registrationNumber: string | null; fullName: string; submissionId: string };
    language: string;
    similarityPct: number;
    indicator: "HIGH" | "MEDIUM" | "LOW";
  }> = [];

  for (let i = 0; i < uniqueSubs.length; i++) {
    for (let j = i + 1; j < uniqueSubs.length; j++) {
      const a = uniqueSubs[i];
      const b = uniqueSubs[j];
      if (a.language !== b.language) continue;
      const sim = jaccardSimilarity(shinglesBySub.get(a.id)!, shinglesBySub.get(b.id)!);
      if (sim >= 50) {
        pairs.push({
          studentA: {
            registrationNumber: a.user?.registrationNumber || null,
            fullName: a.user?.fullName || "Student",
            submissionId: a.id,
          },
          studentB: {
            registrationNumber: b.user?.registrationNumber || null,
            fullName: b.user?.fullName || "Student",
            submissionId: b.id,
          },
          language: a.language,
          similarityPct: sim,
          indicator: sim >= 80 ? "HIGH" : sim >= 65 ? "MEDIUM" : "LOW",
        });
      }
    }
  }

  pairs.sort((x, y) => y.similarityPct - x.similarityPct);
  return {
    analyzedSubmissions: uniqueSubs.length,
    flaggedPairs: pairs.slice(0, 50),
    note: "Token/structural similarity is a review indicator only, not automatic proof of plagiarism.",
  };
}

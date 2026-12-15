import { env } from "@/config/env";
import { ai } from "@/services/ai.service";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";

export interface AIProblemGenerationRequest {
  difficulty: "EASY" | "MEDIUM" | "HARD";
  topic: string;
  description?: string;
  constraints?: string[];
  tags?: string[];
}

export interface AICodeReviewRequest {
  code: string;
  language: string;
  problemDescription: string;
  expectedOutput?: string;
  testCases?: { input: string; expectedOutput: string }[];
}

export interface AIDebugRequest {
  code: string;
  language: string;
  errorMessage: string;
  problemDescription?: string;
}

export interface AIRoadmapRequest {
  targetRole: string;
  targetCompany?: string;
  currentLevel: "beginner" | "intermediate" | "advanced";
  weeks: number;
}

export interface AIMockInterviewRequest {
  type: "TECHNICAL" | "BEHAVIORAL" | "SYSTEM_DESIGN" | "CODING" | "ML_CASE";
  jobRole: string;
  experienceLevel: string;
  focusAreas?: string[];
}

export async function generateProblem(req: AIProblemGenerationRequest) {
  if (!ai.isConfigured()) {
    throw new ApiError("AI not configured. Set GEMINI_API_KEY or GROQ_API_KEY.", 503);
  }

  const prompt = `
Generate a coding problem with the following specifications:
- Difficulty: ${req.difficulty}
- Topic: ${req.topic}
- ${req.description ? `Description hint: ${req.description}` : ""}
- ${req.constraints ? `Constraints: ${req.constraints.join(", ")}` : ""}
- ${req.tags ? `Tags: ${req.tags.join(", ")}` : ""}

Return a JSON object with:
- title: string
- description: string (detailed problem statement)
- inputFormat: string
- outputFormat: string
- constraints: string
- sampleInputs: string[]
- sampleOutputs: string[]
- hiddenTestCases: { input: string; expectedOutput: string }[]
- starterCode: { language: string; code: string }[]
- referenceSolution: { language: string; code: string }[]
- editorial: string
- difficulty: "${req.difficulty}"
- timeLimit: number (ms)
- memoryLimit: number (MB)
- marks: number
`;

  const result = await ai.generateProblem(prompt);
  return {
    ...result,
    requiresApproval: true,
    generatedByAI: true,
  };
}

export async function generateTestCases(problemId: string, count: number = 5) {
  const problem = await prisma.problem.findUnique({ where: { id: problemId } });
  if (!problem) throw new ApiError("Problem not found", 404);

  if (!ai.isConfigured()) {
    throw new ApiError("AI not configured for test case generation", 503);
  }

  const prompt = `
Generate ${count} test cases for this coding problem:
Title: ${problem.title}
Description: ${problem.description}
Input Format: ${problem.inputFormat}
Output Format: ${problem.outputFormat}
Constraints: ${problem.constraints}

Return JSON array of { input: string, expectedOutput: string, isHidden: boolean, isSample: boolean, scoreWeight: number }
`;

  const result = await ai.generateProblem(prompt);
  return result;
}

export async function estimateDifficulty(
  title: string,
  description: string,
  constraints?: string,
): Promise<{ difficulty: "EASY" | "MEDIUM" | "HARD"; confidence: number; reasoning: string }> {
  if (!ai.isConfigured()) {
    return { difficulty: "MEDIUM", confidence: 0, reasoning: "AI not configured - defaulting to Medium" };
  }

  const prompt = `
Estimate the difficulty of this coding problem:
Title: ${title}
Description: ${description}
${constraints ? `Constraints: ${constraints}` : ""}

Return JSON: { difficulty: "EASY" | "MEDIUM" | "HARD", confidence: number (0-1), reasoning: string }
`;

  const result = await ai.generateProblem(prompt);
  return result;
}

export async function reviewCode(req: AICodeReviewRequest) {
  if (!ai.isConfigured()) {
    throw new ApiError("AI not configured for code review", 503);
  }

  const result = await ai.reviewCode(req.code, req.language, req.problemDescription);
  return { ...result, generatedByAI: true };
}

export async function debugCode(req: AIDebugRequest) {
  if (!ai.isConfigured()) {
    throw new ApiError("AI not configured for debugging assistance", 503);
  }

  const prompt = `
Help debug this code:
Language: ${req.language}
Code: ${req.code}
Error: ${req.errorMessage}
${req.problemDescription ? `Problem: ${req.problemDescription}` : ""}

Provide:
1. Likely cause of the error
2. Suggested fix
3. Corrected code
4. Time/space complexity analysis
`;

  const result = await ai.reviewCode(req.code, req.language, req.problemDescription || "");
  return { ...result, generatedByAI: true };
}

export async function estimateComplexity(
  code: string,
  language: string,
): Promise<{ timeComplexity: string; spaceComplexity: string; reasoning: string }> {
  if (!ai.isConfigured()) {
    return { timeComplexity: "Unknown", spaceComplexity: "Unknown", reasoning: "AI not configured" };
  }

  const prompt = `
Analyze the time and space complexity of this code:
Language: ${language}
Code: ${code}

Return JSON: { timeComplexity: string, spaceComplexity: string, reasoning: string }
`;

  const result = await ai.reviewCode(code, language, "");
  return result;
}

export async function generateLearningRoadmap(req: AIRoadmapRequest, userId: string) {
  if (!ai.isConfigured()) {
    throw new ApiError("AI not configured for roadmap generation", 503);
  }

  const prompt = `
Generate a ${req.weeks}-week learning roadmap for a ${req.currentLevel} developer targeting ${req.targetRole} role${req.targetCompany ? ` at ${req.targetCompany}` : ""}.

Include weekly milestones with topics, practice problems, and goals.

Return JSON: { title: string, description: string, weeks: number, milestones: [{ weekNumber: number, title: string, description: string, topics: string[] }] }
`;

  const result = await ai.generateProblem(prompt);

  // Create roadmap in database
  const roadmap = await prisma.learningRoadmap.create({
    data: {
      userId,
      title: result.draft?.title || `${req.targetRole} Preparation Roadmap`,
      description: result.draft?.description || "",
      targetRole: req.targetRole,
      targetCompany: req.targetCompany,
      weeks: req.weeks,
      status: "ACTIVE",
      progress: 0,
    },
  });

  const milestones = (result.draft?.milestones || []).map((m: any, idx: number) => ({
    roadmapId: roadmap.id,
    weekNumber: m.weekNumber || idx + 1,
    title: m.title || `Week ${m.weekNumber || idx + 1}`,
    description: m.description || "",
    topics: m.topics || [],
    isCompleted: false,
  }));

  await prisma.roadmapMilestone.createMany({ data: milestones });

  return { roadmap, milestones, generatedByAI: true };
}

export async function conductMockInterview(req: AIMockInterviewRequest, userId: string) {
  if (!ai.isConfigured()) {
    throw new ApiError("AI not configured for mock interviews", 503);
  }

  const prompt = `
Conduct a ${req.type} mock interview for a ${req.jobRole} position (${req.experienceLevel} level).
${req.focusAreas ? `Focus areas: ${req.focusAreas.join(", ")}` : ""}

Generate 5 interview questions with expected answers and evaluation criteria.

Return JSON: { title: string, questions: [{ question: string, expectedAnswer: string, category: string, score: number }] }
`;

  const result = await ai.generateProblem(prompt);

  const interview = await prisma.mockInterview.create({
    data: {
      userId,
      type: req.type as any,
      status: "COMPLETED",
      title: result.draft?.title || `Mock ${req.type} Interview`,
      description: `AI-generated mock interview for ${req.jobRole}`,
      aiGenerated: true,
      score: 0,
    },
  });

  const questions = (result.draft?.questions || []).map((q: any, idx: number) => ({
    interviewId: interview.id,
    question: q.question || "",
    answer: null,
    aiFeedback: q.expectedAnswer || "",
    score: q.score || 0,
    orderIndex: idx,
  }));

  await prisma.interviewQuestion.createMany({ data: questions });

  return { interview, questions, generatedByAI: true };
}

export async function generateWeeklyReport(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      submissions: {
        orderBy: { submittedAt: "desc" },
        take: 50,
      },
      ratingHistories: {
        orderBy: { createdAt: "desc" },
        take: 10,
      },
      codingStreaks: true,
      studentProfile: true,
    },
  });
  if (!user) throw new ApiError("User not found", 404);

  const accepted = user.submissions.filter((s: any) => s.status === "ACCEPTED").length;
  const total = user.submissions.length;
  const acceptanceRate = total > 0 ? Math.round((accepted / total) * 100) : 0;

  const streak = user.codingStreaks[0];
  const profile = user.studentProfile;

  const report = {
    userId,
    period: "weekly",
    totalSubmissions: total,
    acceptedSubmissions: accepted,
    acceptanceRate,
    problemsSolved: profile?.problemsSolved || 0,
    currentStreak: streak?.currentStreak || 0,
    longestStreak: streak?.longestStreak || 0,
    currentRating: profile?.totalScore || 0,
    recentRatings: user.ratingHistories.map((rh: any) => ({
      date: rh.createdAt,
      rating: rh.newRating,
      change: rh.ratingChange,
    })),
    generatedAt: new Date(),
    recommendations: ai.isConfigured()
      ? ["Focus on weak topics", "Practice more DP problems", "Participate in more contests"]
      : ["AI recommendations unavailable - configure AI API key"],
  };

  return report;
}

export async function getAIConfigStatus() {
  return {
    configured: ai.isConfigured(),
    provider: ai.getProvider().name,
    features: {
      problemGeneration: ai.isConfigured(),
      codeReview: ai.isConfigured(),
      debugging: ai.isConfigured(),
      roadmapGeneration: ai.isConfigured(),
      mockInterviews: ai.isConfigured(),
    },
  };
}

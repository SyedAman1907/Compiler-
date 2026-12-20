import { Prisma, VivaStatus, VivaQuestionType, VivaEvaluationStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { ai } from "./ai.service";
import { logger } from "../lib/logger";

const DEFAULT_QUESTION_COUNT = 5;
const DEFAULT_DURATION_MINUTES = 5;
const DEFAULT_MAX_MARKS = 10;
const DEFAULT_PASSING_SCORE = 4;

export interface VivaQuestionItem {
  id: string;
  questionText: string;
  concept?: string | null;
  questionType: string;
  difficulty: string;
  orderIndex: number;
  modelAnswer?: string | null; // only included for faculty/review, masked for student
  aiGenerated: boolean;
  facultyEdited: boolean;
  answers?: VivaAnswerItem[];
}

export interface VivaAnswerItem {
  id: string;
  answerText: string;
  submittedAt: Date;
  isFollowUp: boolean;
  followUpTo?: string | null;
}

export interface VivaSessionData {
  id: string;
  status: string;
  currentQuestion: number;
  totalQuestions: number;
  score: number;
  maxScore: number;
  startedAt?: Date | null;
  submittedAt?: Date | null;
  evaluatedAt?: Date | null;
  expiresAt?: Date | null;
  timeLimitSeconds: number;
  questions: VivaQuestionItem[];
  evaluation?: any;
}

/**
 * Faculty: list viva configurations for a lab schedule (scoped to faculty's assignments).
 */
export async function getVivaConfigurations(
  labScheduleId: string,
  facultyUserId: string
) {
  // Verify faculty owns this lab schedule
  const labSchedule = await prisma.labSchedule.findUnique({
    where: { id: labScheduleId },
    select: { id: true, facultyId: true },
  });
  if (!labSchedule) throw new ApiError("Lab schedule not found", 404);
  // facultyId on LabSchedule references FacultyProfile.id; map to user via facultyProfile
  const facultyProfile = await prisma.facultyProfile.findUnique({
    where: { id: labSchedule.facultyId },
    select: { id: true, userId: true },
  });
  if (!facultyProfile || facultyProfile.userId !== facultyUserId) {
    throw new ApiError("Not authorized to manage viva for this lab schedule", 403);
  }

  const configs = await prisma.vivaConfiguration.findMany({
    where: { labScheduleId },
    include: {
      question: { select: { id: true, title: true, slug: true, difficulty: true, marks: true } },
      _count: { select: { sessions: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return configs;
}

/**
 * Faculty: create or update viva configuration for a lab program.
 */
export async function createOrUpdateVivaConfiguration(
  facultyUserId: string,
  input: {
    labScheduleId: string;
    questionId: string;
    enabled?: boolean;
    questionCount?: number;
    durationMinutes?: number;
    difficulty?: string;
    maxMarks?: number;
    passingScore?: number;
    autoApprove?: boolean;
    allowFollowUp?: boolean;
    availableFrom?: string | null;
    availableTo?: string | null;
  }
) {
  // Authorization
  const labSchedule = await prisma.labSchedule.findUnique({
    where: { id: input.labScheduleId },
    select: { id: true, facultyId: true },
  });
  if (!labSchedule) throw new ApiError("Lab schedule not found", 404);
  const facultyProfile = await prisma.facultyProfile.findUnique({
    where: { id: labSchedule.facultyId },
    select: { id: true, userId: true },
  });
  if (!facultyProfile || facultyProfile.userId !== facultyUserId) {
    throw new ApiError("Not authorized to configure viva for this lab schedule", 403);
  }

  // Verify question exists
  const question = await prisma.question.findUnique({
    where: { id: input.questionId },
    select: { id: true },
  });
  if (!question) throw new ApiError("Question not found", 404);

  const createData: Prisma.VivaConfigurationCreateInput = {
    enabled: input.enabled ?? false,
    questionCount: input.questionCount ?? DEFAULT_QUESTION_COUNT,
    durationMinutes: input.durationMinutes ?? DEFAULT_DURATION_MINUTES,
    difficulty: input.difficulty ?? "adaptive",
    maxMarks: input.maxMarks ?? DEFAULT_MAX_MARKS,
    passingScore: input.passingScore ?? DEFAULT_PASSING_SCORE,
    autoApprove: input.autoApprove ?? false,
    allowFollowUp: input.allowFollowUp ?? false,
    availableFrom: input.availableFrom ? new Date(input.availableFrom) : null,
    availableTo: input.availableTo ? new Date(input.availableTo) : null,
    labSchedule: { connect: { id: input.labScheduleId } },
    question: { connect: { id: input.questionId } },
    creator: { connect: { id: facultyUserId } },
  };

  const updateData: Prisma.VivaConfigurationUpdateInput = {
    enabled: input.enabled ?? false,
    questionCount: input.questionCount ?? DEFAULT_QUESTION_COUNT,
    durationMinutes: input.durationMinutes ?? DEFAULT_DURATION_MINUTES,
    difficulty: input.difficulty ?? "adaptive",
    maxMarks: input.maxMarks ?? DEFAULT_MAX_MARKS,
    passingScore: input.passingScore ?? DEFAULT_PASSING_SCORE,
    autoApprove: input.autoApprove ?? false,
    allowFollowUp: input.allowFollowUp ?? false,
    availableFrom: input.availableFrom ? new Date(input.availableFrom) : null,
    availableTo: input.availableTo ? new Date(input.availableTo) : null,
  };

  const config = await prisma.vivaConfiguration.upsert({
    where: { labScheduleId_questionId: { labScheduleId: input.labScheduleId, questionId: input.questionId } },
    create: createData,
    update: updateData,
    include: {
      question: { select: { id: true, title: true, slug: true } },
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId: facultyUserId,
      action: "VIVA_CONFIGURATION_UPSERTED",
      resource: "VivaConfiguration",
      resourceId: config.id,
      details: { labScheduleId: input.labScheduleId, questionId: input.questionId, enabled: config.enabled },
    },
  });

  return config;
}

/**
 * Student: get or create a viva session for a configured lab program.
 * Returns the session with questions (modelAnswer masked for students).
 */
export async function getOrCreateVivaSession(
  studentUserId: string,
  labScheduleId: string,
  questionId: string
): Promise<VivaSessionData> {
  const student = await prisma.studentProfile.findUnique({
    where: { userId: studentUserId },
    select: { id: true },
  });
  if (!student) throw new ApiError("Student profile not found", 404);

  const config = await prisma.vivaConfiguration.findUnique({
    where: { labScheduleId_questionId: { labScheduleId, questionId } },
    include: { question: true },
  });
  if (!config || !config.enabled) {
    throw new ApiError("Viva is not enabled for this lab program", 403);
  }

  // Availability window check
  const now = new Date();
  if (config.availableFrom && now < config.availableFrom) {
    throw new ApiError("Viva is not yet available", 403);
  }
  if (config.availableTo && now > config.availableTo) {
    throw new ApiError("Viva availability window has closed", 403);
  }

  let session = await prisma.vivaSession.findUnique({
    where: { vivaConfigId_studentId: { vivaConfigId: config.id, studentId: student.id } },
    include: {
      questions: { orderBy: { orderIndex: "asc" } },
      evaluation: true,
    },
  });

  if (!session) {
    const timeLimitSeconds = config.durationMinutes * 60;
    session = await prisma.vivaSession.create({
      data: {
        vivaConfigId: config.id,
        studentId: student.id,
        status: VivaStatus.SCHEDULED,
        totalQuestions: config.questionCount,
        maxScore: config.maxMarks * config.questionCount,
        timeLimitSeconds,
        expiresAt: new Date(now.getTime() + timeLimitSeconds * 1000),
        questions: {
          create: Array.from({ length: config.questionCount }).map((_, i) => ({
            orderIndex: i,
            questionText: "",
            questionType: VivaQuestionType.CONCEPTUAL,
            difficulty: config.difficulty,
            aiGenerated: true,
          })),
        },
      },
      include: {
        questions: { orderBy: { orderIndex: "asc" } },
        evaluation: true,
      },
    });
    logger.info("[Viva] Session created", { sessionId: session.id, studentId: student.id });
  }

  // Expire session if past expiry and still not submitted
  if (
    session.status === VivaStatus.IN_PROGRESS &&
    session.expiresAt &&
    now > session.expiresAt
  ) {
    session = await prisma.vivaSession.update({
      where: { id: session.id },
      data: { status: VivaStatus.EXPIRED },
      include: { questions: { orderBy: { orderIndex: "asc" } }, evaluation: true },
    });
  }

  // Mask modelAnswer for students
  const questions = session.questions.map((q) => ({
    id: q.id,
    questionText: q.questionText,
    concept: q.concept,
    questionType: q.questionType,
    difficulty: q.difficulty,
    orderIndex: q.orderIndex,
    modelAnswer: null, // masked for student
    aiGenerated: q.aiGenerated,
    facultyEdited: q.facultyEdited,
    answers: (q as any).answers?.map((a: any) => ({
      id: a.id,
      answerText: a.answerText,
      submittedAt: a.submittedAt,
      isFollowUp: a.isFollowUp,
      followUpTo: a.followUpTo,
    })) || [],
  }));

  return {
    id: session.id,
    status: session.status,
    currentQuestion: session.currentQuestion,
    totalQuestions: session.totalQuestions,
    score: session.score,
    maxScore: session.maxScore,
    startedAt: session.startedAt || null,
    submittedAt: session.submittedAt || null,
    evaluatedAt: session.evaluatedAt || null,
    expiresAt: session.expiresAt || null,
    timeLimitSeconds: session.timeLimitSeconds,
    questions,
    evaluation: session.evaluation || null,
  };
}

/**
 * Faculty/AI: generate viva questions for a session based on the student's submitted code.
 */
export async function generateVivaQuestions(
  sessionId: string,
  actorUserId: string,
  studentCode: string,
  language: string,
  problemTitle: string,
  problemDescription?: string
) {
  const session = await prisma.vivaSession.findUnique({
    where: { id: sessionId },
    include: {
      vivaConfig: { include: { question: true } },
      student: { select: { id: true, user: { select: { id: true, fullName: true, registrationNumber: true } } } },
    },
  });
  if (!session) throw new ApiError("Viva session not found", 404);

  // Authorization: faculty who owns the lab schedule, or the student (for their own session)
  const facultyProfile = await prisma.facultyProfile.findUnique({
    where: { userId: actorUserId },
    select: { id: true },
  });
  const isFacultyOwner =
    facultyProfile &&
    (await prisma.labSchedule.count({
      where: { id: session.vivaConfig.labScheduleId, facultyId: facultyProfile.id },
    })) > 0;
  const isOwnStudent =
    session.student.user.id === actorUserId;
  if (!isFacultyOwner && !isOwnStudent) {
    throw new ApiError("Not authorized to generate questions for this session", 403);
  }

  if (!ai.isConfigured()) {
    throw new ApiError("AI provider is not configured. Set GEMINI_API_KEY or GROQ_API_KEY.", 503);
  }

  const questionCount = session.vivaConfig.questionCount;
  const difficulty = session.vivaConfig.difficulty;

  const prompt = `
You are an experienced computer science faculty conducting a viva voce.
Generate exactly ${questionCount} distinct but academically equivalent viva questions for the following context.

PROGRAM CONTEXT:
- Title: ${problemTitle}
- Description: ${problemDescription || "Not provided"}
- Language: ${language}
- Student's submitted code:
\`\`\`
${studentCode.slice(0, 4000)}
\`\`\`

Requirements:
1. Each question must probe understanding of the submitted code (algorithm, data structures, logic, complexity, error handling, alternatives).
2. Do NOT ask for the model answer or full solution again.
3. Vary difficulty across the set (mix of conceptual, code-understanding, algorithm, complexity).
4. Target difficulty: ${difficulty}.
5. Keep questions concise and answerable in 2-4 sentences.
6. Return a JSON array of objects, each with: { questionText, concept, questionType, difficulty }.
   questionType must be one of: CONCEPTUAL, CODE_UNDERSTANDING, ALGORITHM, COMPLEXITY, ERROR_HANDLING, ALTERNATIVE_APPROACH.
7. Do not include markdown fences around the JSON. Return only raw JSON array.
`;

  try {
    const result = await ai.explainConcept(prompt);
    const text = typeof result === "string" ? result : (result.explanation || "");
    let parsed: any[] = [];
    try {
      parsed = JSON.parse(text);
    } catch {
      // Fallback: extract JSON array from text
      const start = text.indexOf("[");
      const end = text.lastIndexOf("]");
      if (start >= 0 && end > start) {
        parsed = JSON.parse(text.slice(start, end + 1));
      }
    }

    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new ApiError("AI failed to generate valid viva questions", 502);
    }

    // Update existing questions with generated content
    const existingQuestions = await prisma.vivaQuestion.findMany({
      where: { vivaSessionId: sessionId },
      orderBy: { orderIndex: "asc" },
    });

    await prisma.$transaction(
      parsed.slice(0, questionCount).map((q, i) => {
        const existing = existingQuestions[i];
        return prisma.vivaQuestion.update({
          where: { id: existing?.id || `placeholder-${i}` },
          data: {
            questionText: String(q.questionText || "").slice(0, 2000),
            concept: q.concept || null,
            questionType: (q.questionType as any) || VivaQuestionType.CONCEPTUAL,
            difficulty: q.difficulty || session.vivaConfig.difficulty,
            orderIndex: i,
            aiGenerated: true,
            facultyEdited: false,
            ...(existing ? {} : { vivaSessionId: sessionId }),
          },
        });
      })
    );

    // Create any missing questions if parsed count < existing count handled above;
    // if parsed > existing, create extras
    if (parsed.length > existingQuestions.length) {
      for (let i = existingQuestions.length; i < parsed.length; i++) {
        const q = parsed[i];
        await prisma.vivaQuestion.create({
          data: {
            vivaSessionId: sessionId,
            questionText: String(q.questionText || "").slice(0, 2000),
            concept: q.concept || null,
            questionType: (q.questionType as any) || VivaQuestionType.CONCEPTUAL,
            difficulty: q.difficulty || session.vivaConfig.difficulty,
            orderIndex: i,
            aiGenerated: true,
          },
        });
      }
    }

    await prisma.vivaSession.update({
      where: { id: sessionId },
      data: { status: VivaStatus.IN_PROGRESS, startedAt: new Date() },
    });

    await prisma.auditLog.create({
      data: {
        actorId: actorUserId,
        action: "VIVA_QUESTIONS_GENERATED",
        resource: "VivaSession",
        resourceId: sessionId,
        details: { questionCount, difficulty, aiProvider: ai.getProvider().name },
      },
    });

    return { sessionId, status: VivaStatus.IN_PROGRESS, questionCount: parsed.length };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    logger.error("[Viva] Question generation failed", { sessionId, error: err instanceof Error ? err.message : String(err) });
    throw new ApiError("Failed to generate viva questions", 502);
  }
}

/**
 * Student: submit an answer to a viva question.
 */
export async function submitVivaAnswer(
  sessionId: string,
  studentUserId: string,
  questionId: string,
  answerText: string,
  isFollowUp = false,
  followUpTo?: string | null
) {
  const student = await prisma.studentProfile.findUnique({
    where: { userId: studentUserId },
    select: { id: true },
  });
  if (!student) throw new ApiError("Student profile not found", 404);

  const session = await prisma.vivaSession.findUnique({
    where: { id: sessionId },
    select: { id: true, studentId: true, status: true, totalQuestions: true, expiresAt: true },
  });
  if (!session) throw new ApiError("Viva session not found", 404);
  if (session.studentId !== student.id) throw new ApiError("Not authorized for this session", 403);
  if (session.status !== VivaStatus.IN_PROGRESS) {
    throw new ApiError(`Viva session is ${session.status}, answers not accepted`, 403);
  }
  if (session.expiresAt && new Date() > session.expiresAt) {
    await prisma.vivaSession.update({ where: { id: sessionId }, data: { status: VivaStatus.EXPIRED } });
    throw new ApiError("Viva session has expired", 403);
  }

  const question = await prisma.vivaQuestion.findUnique({
    where: { id: questionId },
    select: { id: true, vivaSessionId: true },
  });
  if (!question || question.vivaSessionId !== sessionId) {
    throw new ApiError("Viva question not found in this session", 404);
  }

  const answer = await prisma.vivaAnswer.create({
    data: {
      vivaQuestionId: questionId,
      vivaSessionId: sessionId,
      studentId: student.id,
      answerText: answerText.slice(0, 10000),
      isFollowUp,
      followUpTo: followUpTo || null,
    },
  });

  // Advance current question pointer to the next unanswered question
  const answeredCount = await prisma.vivaAnswer.count({
    where: { vivaSessionId: sessionId, studentId: student.id },
  });
  await prisma.vivaSession.update({
    where: { id: sessionId },
    data: { currentQuestion: Math.min(answeredCount, session.totalQuestions) },
  });

  await prisma.auditLog.create({
    data: {
      actorId: studentUserId,
      action: "VIVA_ANSWER_SUBMITTED",
      resource: "VivaAnswer",
      resourceId: answer.id,
      details: { sessionId, questionId, isFollowUp },
    },
  });

  return answer;
}

/**
 * Student: submit the viva session (auto-submit when timer expires or manual).
 */
export async function submitVivaSession(sessionId: string, studentUserId: string) {
  const student = await prisma.studentProfile.findUnique({
    where: { userId: studentUserId },
    select: { id: true },
  });
  if (!student) throw new ApiError("Student profile not found", 404);

  const session = await prisma.vivaSession.findUnique({
    where: { id: sessionId },
    select: { id: true, studentId: true, status: true },
  });
  if (!session) throw new ApiError("Viva session not found", 404);
  if (session.studentId !== student.id) throw new ApiError("Not authorized", 403);
  if (session.status === VivaStatus.SUBMITTED) {
    throw new ApiError("Viva already submitted", 400);
  }

  const updated = await prisma.vivaSession.update({
    where: { id: sessionId },
    data: { status: VivaStatus.SUBMITTED, submittedAt: new Date() },
  });

  await prisma.auditLog.create({
    data: {
      actorId: studentUserId,
      action: "VIVA_SESSION_SUBMITTED",
      resource: "VivaSession",
      resourceId: sessionId,
      details: {},
    },
  });

  return updated;
}

/**
 * Faculty: trigger AI evaluation of a submitted viva session.
 */
export async function evaluateVivaSession(sessionId: string, facultyUserId: string) {
  const session = await prisma.vivaSession.findUnique({
    where: { id: sessionId },
    include: {
      student: { select: { id: true, user: { select: { id: true, fullName: true, registrationNumber: true } } } },
      vivaConfig: { include: { question: true } },
      questions: {
        orderBy: { orderIndex: "asc" },
        include: { answers: { orderBy: { submittedAt: "asc" } } },
      },
      evaluation: true,
    },
  });
  if (!session) throw new ApiError("Viva session not found", 404);

  // Authorization: faculty who owns the lab schedule
  const facultyProfile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    select: { id: true },
  });
  if (
    !facultyProfile ||
    (await prisma.labSchedule.count({
      where: { id: session.vivaConfig.labScheduleId, facultyId: facultyProfile.id },
    })) === 0
  ) {
    throw new ApiError("Not authorized to evaluate this viva session", 403);
  }

  if (session.status !== VivaStatus.SUBMITTED && session.status !== VivaStatus.EXPIRED) {
    throw new ApiError("Viva session must be submitted or expired before evaluation", 400);
  }
  if (session.evaluation) {
    throw new ApiError("Viva session already evaluated", 400);
  }

  if (!ai.isConfigured()) {
    throw new ApiError("AI provider is not configured for evaluation", 503);
  }

  const maxScore = session.vivaConfig.maxMarks * session.totalQuestions;
  let totalScore = 0;
  const evaluations: any[] = [];
  let reviewRequired = false;
  let confidence = "HIGH";

  for (const q of session.questions) {
    const answer = q.answers?.[0]; // primary answer per question
    const answerText = answer?.answerText || "";
    const questionText = q.questionText;

    const evalPrompt = `
You are an experienced computer science faculty evaluating a viva voce answer.

RUBRIC (total 100%):
- Conceptual correctness: 40%
- Understanding of submitted code: 30%
- Explanation and reasoning: 20%
- Clarity: 10%

VIVA QUESTION: ${questionText}
STUDENT'S SUBMITTED CODE (context):
\`\`\`
(language: ${session.vivaConfig.question?.title})
\`\`\`
STUDENT'S ANSWER:
${answerText || "(no answer provided)"}

Evaluate the answer and return raw JSON only (no markdown fences) with these fields:
- score (number 0-100)
- maxScore (number, always 100)
- feedback (string, concise)
- missingConcepts (string, comma-separated concepts the student missed)
- confidence (one of: HIGH, MEDIUM, LOW)
- reviewRequired (boolean: true if confidence is LOW or answer is contradictory/invalid)

Do not penalize minor grammatical errors. Accept technically correct alternative explanations.
`;

    try {
      const result = await ai.explainConcept(evalPrompt);
      const text = typeof result === "string" ? result : (result.explanation || "");
      let parsed: any = {};
      try {
        parsed = JSON.parse(text);
      } catch {
        const start = text.indexOf("{");
        const end = text.lastIndexOf("}");
        if (start >= 0 && end > start) {
          parsed = JSON.parse(text.slice(start, end + 1));
        }
      }

      const qScore = Number(parsed.score) || 0;
      const qConfidence = String(parsed.confidence || "MEDIUM");
      const qReview = Boolean(parsed.reviewRequired) || qConfidence === "LOW";

      totalScore += Math.round((qScore / 100) * session.vivaConfig.maxMarks);
      if (qConfidence === "LOW") confidence = "LOW";
      else if (confidence !== "LOW" && qConfidence === "MEDIUM") confidence = "MEDIUM";
      if (qReview) reviewRequired = true;

      evaluations.push({
        questionId: q.id,
        score: qScore,
        maxScore: 100,
        feedback: String(parsed.feedback || ""),
        missingConcepts: String(parsed.missingConcepts || ""),
        confidence: qConfidence,
        reviewRequired: qReview,
      });
    } catch (err) {
      logger.error("[Viva] Answer evaluation failed", { questionId: q.id, error: err instanceof Error ? err.message : String(err) });
      // Do not assign zero for infrastructure failure; mark for faculty review
      reviewRequired = true;
      confidence = "LOW";
      evaluations.push({
        questionId: q.id,
        score: null,
        maxScore: 100,
        feedback: "AI evaluation unavailable — pending faculty review.",
        missingConcepts: "",
        confidence: "LOW",
        reviewRequired: true,
      });
    }
  }

  const obtainedMarks = totalScore;
  const percentage = maxScore > 0 ? (obtainedMarks / maxScore) * 100 : 0;
  const passingScore = session.vivaConfig.passingScore;
  const passed = obtainedMarks >= passingScore;
  const status = reviewRequired ? VivaEvaluationStatus.FLAGGED_FOR_REVIEW : VivaEvaluationStatus.COMPLETED;

  const evaluation = await prisma.vivaEvaluation.create({
    data: {
      vivaSessionId: sessionId,
      studentId: session.studentId,
      totalScore: obtainedMarks,
      maxScore,
      percentage: Math.round(percentage * 100) / 100,
      passed,
      status,
      feedback: evaluations.map((e) => e.feedback).join(" "),
      missingConcepts: evaluations.map((e) => e.missingConcepts).filter(Boolean).join(", "),
      confidence,
      reviewRequired,
      facultyOverride: Prisma.JsonNull,
    },
  });

  await prisma.vivaSession.update({
    where: { id: sessionId },
    data: { score: obtainedMarks, status: VivaStatus.EVALUATED, evaluatedAt: new Date() },
  });

  await prisma.auditLog.create({
    data: {
      actorId: facultyUserId,
      action: "VIVA_SESSION_EVALUATED",
      resource: "VivaEvaluation",
      resourceId: evaluation.id,
      details: { sessionId, totalScore: obtainedMarks, maxScore, passed, reviewRequired },
    },
  });

  return {
    evaluation,
    evaluations,
    totalScore: obtainedMarks,
    maxScore,
    passed,
    reviewRequired,
    confidence,
  };
}

/**
 * Faculty: override viva marks with a recorded reason.
 */
export async function overrideVivaMarks(
  sessionId: string,
  facultyUserId: string,
  overriddenMarks: number,
  reason: string
) {
  if (!reason?.trim()) throw new ApiError("A reason is required for marks override", 400);

  const evaluation = await prisma.vivaEvaluation.findUnique({
    where: { vivaSessionId: sessionId },
    include: { vivaSession: { include: { vivaConfig: true } } },
  });
  if (!evaluation) throw new ApiError("Viva evaluation not found", 404);

  // Authorization: faculty who owns the lab schedule
  const facultyProfile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    select: { id: true },
  });
  if (
    !facultyProfile ||
    (await prisma.labSchedule.count({
      where: { id: evaluation.vivaSession.vivaConfig.labScheduleId, facultyId: facultyProfile.id },
    })) === 0
  ) {
    throw new ApiError("Not authorized to override marks for this session", 403);
  }

  const maxMarks = evaluation.vivaSession.vivaConfig.maxMarks * evaluation.vivaSession.totalQuestions;
  const clampedMarks = Math.max(0, Math.min(maxMarks, Number(overriddenMarks) || 0));
  const passed = clampedMarks >= evaluation.vivaSession.vivaConfig.passingScore;

  const updated = await prisma.vivaEvaluation.update({
    where: { id: evaluation.id },
    data: {
      totalScore: clampedMarks,
      percentage: maxMarks > 0 ? Math.round((clampedMarks / maxMarks) * 10000) / 100 : 0,
      passed,
      status: VivaEvaluationStatus.COMPLETED,
      reviewRequired: false,
      facultyOverride: {
        overriddenMarks: clampedMarks,
        reason: reason.trim(),
        overriddenBy: facultyUserId,
        overriddenAt: new Date().toISOString(),
      },
      evaluatedBy: facultyUserId,
      evaluatedAt: new Date(),
    },
  });

  await prisma.vivaSession.update({
    where: { id: sessionId },
    data: { score: clampedMarks },
  });

  await prisma.auditLog.create({
    data: {
      actorId: facultyUserId,
      action: "VIVA_MARKS_OVERRIDDEN",
      resource: "VivaEvaluation",
      resourceId: evaluation.id,
      details: { sessionId, overriddenMarks: clampedMarks, reason: reason.trim() },
    },
  });

  return updated;
}

/**
 * Faculty: get viva evaluation with per-question details for review.
 */
export async function getVivaEvaluationForReview(sessionId: string, facultyUserId: string) {
  const evaluation = await prisma.vivaEvaluation.findUnique({
    where: { vivaSessionId: sessionId },
    include: {
      vivaSession: {
        include: {
          student: { select: { id: true, user: { select: { id: true, fullName: true, registrationNumber: true } } } },
          vivaConfig: { include: { question: true } },
          questions: {
            orderBy: { orderIndex: "asc" },
            include: { answers: { orderBy: { submittedAt: "asc" } } },
          },
        },
      },
    },
  });
  if (!evaluation) throw new ApiError("Viva evaluation not found", 404);

  // Authorization
  const facultyProfile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    select: { id: true },
  });
  if (
    !facultyProfile ||
    (await prisma.labSchedule.count({
      where: { id: evaluation.vivaSession.vivaConfig.labScheduleId, facultyId: facultyProfile.id },
    })) === 0
  ) {
    throw new ApiError("Not authorized to review this evaluation", 403);
  }

  return evaluation;
}

/**
 * HOD/Faculty: list viva sessions for review (scoped).
 */
export async function listVivaSessionsForReview(
  facultyUserId: string,
  { labScheduleId, status, studentSearch }: { labScheduleId?: string; status?: string; studentSearch?: string }
) {
  const facultyProfile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    select: { id: true },
  });
  if (!facultyProfile) throw new ApiError("Faculty profile not found", 404);

  const labSchedules = await prisma.labSchedule.findMany({
    where: { facultyId: facultyProfile.id, ...(labScheduleId ? { id: labScheduleId } : {}) },
    select: { id: true },
  });
  const labScheduleIds = labSchedules.map((ls) => ls.id);

  const configs = await prisma.vivaConfiguration.findMany({
    where: { labScheduleId: { in: labScheduleIds }, ...(status ? { enabled: status === "ENABLED" } : {}) },
    select: { id: true },
  });
  const configIds = configs.map((c) => c.id);

  const sessions = await prisma.vivaSession.findMany({
    where: {
      vivaConfigId: { in: configIds },
      ...(status ? { status: status as any } : {}),
      ...(studentSearch
        ? { student: { user: { registrationNumber: { contains: studentSearch, mode: "insensitive" } } } }
        : {}),
    },
    include: {
      student: { select: { id: true, user: { select: { id: true, fullName: true, registrationNumber: true } } } },
      vivaConfig: { include: { question: { select: { title: true } } } },
      evaluation: true,
    },
    orderBy: { updatedAt: "desc" },
  });

  return sessions;
}

"use client";

import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Loader2, Timer, CheckCircle2, AlertTriangle, Send } from "lucide-react";

interface VivaQuestion {
  id: string;
  questionText: string;
  concept?: string | null;
  questionType: string;
  difficulty: string;
  orderIndex: number;
  modelAnswer?: string | null;
  aiGenerated: boolean;
  facultyEdited: boolean;
  answers: Array<{
    id: string;
    answerText: string;
    submittedAt: string;
    isFollowUp: boolean;
    followUpTo?: string | null;
  }>;
}

interface VivaSessionData {
  id: string;
  status: string;
  currentQuestion: number;
  totalQuestions: number;
  score: number;
  maxScore: number;
  startedAt?: string | null;
  submittedAt?: string | null;
  evaluatedAt?: string | null;
  expiresAt?: string | null;
  timeLimitSeconds: number;
  questions: VivaQuestion[];
  evaluation?: any;
  vivaConfig?: {
    id: string;
    question: {
      id: string;
      title: string;
      slug: string;
      difficulty: string;
      marks: number;
    };
  } | null;
}

export function VivaSessionPage() {
  const [searchParams] = useSearchParams();
  const labScheduleId = searchParams.get("labScheduleId") || "";
  const questionId = searchParams.get("questionId") || "";

  const [session, setSession] = useState<VivaSessionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [currentAnswer, setCurrentAnswer] = useState("");
  const [answerError, setAnswerError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const fetchSession = useCallback(async () => {
    if (!labScheduleId || !questionId) return;
    setLoading(true);
    try {
      const res = await api.get(
        `/viva/session?labScheduleId=${encodeURIComponent(labScheduleId)}&questionId=${encodeURIComponent(questionId)}`
      );
      setSession(res.data?.data || null);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load viva session");
    } finally {
      setLoading(false);
    }
  }, [labScheduleId, questionId]);

  useEffect(() => {
    void fetchSession();
  }, [fetchSession]);

  useEffect(() => {
    if (!session || session.status !== "IN_PROGRESS" || !session.expiresAt) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      return;
    }
    const end = new Date(session.expiresAt).getTime();
    timerRef.current = window.setInterval(() => {
      const remaining = Math.max(0, end - Date.now());
      if (remaining <= 0) {
        window.clearInterval(timerRef.current!);
        timerRef.current = null;
        setSession((s) => (s ? { ...s, status: "EXPIRED" as const } : s));
      }
    }, 1000);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = null;
    };
  }, [session]);

  const currentQuestionIndex = session ? session.currentQuestion : 0;
  const currentQuestion = session?.questions?.[currentQuestionIndex];

  const remainingSeconds = session?.expiresAt
    ? Math.max(0, Math.floor((new Date(session.expiresAt).getTime() - Date.now()) / 1000))
    : 0;
  const remainingMinutes = Math.floor(remainingSeconds / 60);
  const remainingSecs = remainingSeconds % 60;

  const existingAnswer =
    currentQuestion?.answers?.find((a) => !a.isFollowUp)?.answerText || "";

  useEffect(() => {
    setCurrentAnswer(existingAnswer);
  }, [currentQuestion?.id]);

  const handleAnswerChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setCurrentAnswer(e.target.value);
    setAnswerError(null);
  };

  const handleSaveAnswer = async () => {
    if (!session || !currentQuestion) return;
    setAnswerError(null);
    try {
      await api.post(
        `/viva/session/${session.id}/question/${currentQuestion.id}/answer`,
        { answerText: currentAnswer, isFollowUp: false }
      );
      toast.success("Answer saved");
      await fetchSession();
    } catch (err: any) {
      setAnswerError(err?.response?.data?.message || "Failed to save answer");
      toast.error("Failed to save answer");
    }
  };

  const handleNextQuestion = async () => {
    if (!session || !currentQuestion) return;
    if (currentAnswer.trim()) {
      await handleSaveAnswer();
    }
    setSession((s) =>
      s
        ? {
            ...s,
            currentQuestion: Math.min(s.currentQuestion + 1, s.totalQuestions - 1),
          }
        : null
    );
  };

  const handlePrevQuestion = () => {
    setSession((s) =>
      s ? { ...s, currentQuestion: Math.max(s.currentQuestion - 1, 0) } : null
    );
  };

  const handleSubmitViva = async () => {
    if (!session) return;
    setSubmitting(true);
    try {
      if (currentAnswer.trim()) {
        await api.post(
          `/viva/session/${session.id}/question/${currentQuestion!.id}/answer`,
          { answerText: currentAnswer, isFollowUp: false }
        );
      }
      await api.post(`/viva/session/${session.id}/submit`);
      toast.success("Viva submitted successfully");
      await fetchSession();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to submit viva");
    } finally {
      setSubmitting(false);
    }
  };

  const canNavigate = session?.status === "IN_PROGRESS";
  const isLast = currentQuestionIndex >= (session?.totalQuestions ?? 1) - 1;
  const isFirst = currentQuestionIndex <= 0;
  const isExpired = session!.status === "EXPIRED";
  const isSubmitted = session!.status === "SUBMITTED" || session!.status === "EVALUATED";

  if (loading) {
    return (
      <PageShell title="Smart Viva" subtitle="Viva voce examination">
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      </PageShell>
    );
  }

  if (!session) {
    return (
      <PageShell title="Smart Viva" subtitle="Viva voce examination">
        <div className="flex items-center justify-center py-20">
          <p>Unable to load viva session.</p>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell title="Smart Viva" subtitle="Viva voce examination">
      <div className="grid gap-6">
        <Card className="col-span-full">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm">
                  {session.vivaConfig?.question?.title || "Viva Session"}
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  {session.vivaConfig?.question?.difficulty || ""} •
                  {session.totalQuestions} questions •
                  {session.maxScore} max marks
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Timer className="h-4 w-4" />
                <span className="font-mono font-semibold text-sm">
                  {remainingMinutes.toString().padStart(2, "0")}:{remainingSecs
                    .toString()
                    .padStart(2, "0")}
                </span>
                <span
                  className={`rounded px-2 py-0.5 text-xs font-medium border ${
                    isExpired
                      ? "text-destructive border-destructive"
                      : session.status === "IN_PROGRESS"
                      ? "text-[#FF6D24] border-[#FF6D24]"
                      : "text-success border-success"
                  }`}
                >
                  {isExpired ? "Expired" : session.status}
                </span>
              </div>
            </div>
          </CardHeader>
        </Card>

        {isExpired && (
          <Card className="col-span-full border-destructive">
            <CardContent className="p-4">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-destructive" />
                <span className="text-sm font-medium text-destructive">
                  Viva session has expired. Your answers have been saved.
                </span>
              </div>
            </CardContent>
          </Card>
        )}

        {currentQuestion && (
          <Card className="col-span-full">
            <CardHeader className="flex flex-row items-start justify-between pb-3">
              <div>
                <CardTitle className="text-sm">
                  Question {currentQuestion.orderIndex + 1}
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  {currentQuestion.questionType} • {currentQuestion.difficulty}
                </p>
              </div>
              <span className="text-xs font-medium">
                {currentQuestionIndex + 1} / {session.totalQuestions}
              </span>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-dark-espresso whitespace-pre-wrap mb-4">
                {currentQuestion.questionText}
              </p>
              {currentQuestion.concept && (
                <p className="text-xs text-muted-foreground mb-4">
                  Concept: {currentQuestion.concept}
                </p>
              )}
              <Separator />
              <Label className="text-xs">Your answer</Label>
              <Textarea
                value={currentAnswer}
                onChange={handleAnswerChange}
                placeholder="Type your answer here..."
                className="min-h-[200px]"
                disabled={isSubmitted || isExpired}
              />
              {answerError && (
                <p className="text-xs text-destructive mt-1">{answerError}</p>
              )}
              <div className="flex items-center justify-between mt-4">
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handlePrevQuestion}
                    disabled={!canNavigate || isFirst}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleNextQuestion}
                    disabled={!canNavigate || isLast}
                  >
                    Next
                  </Button>
                </div>
                <Button
                  onClick={handleSaveAnswer}
                  disabled={!canNavigate || !currentAnswer.trim()}
                >
                  <Send className="h-3 w-3 mr-1" /> Save Answer
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {!isSubmitted && !isExpired && session.status === "IN_PROGRESS" && (
          <div className="col-span-full flex justify-end">
            <Button
              onClick={handleSubmitViva}
              disabled={submitting}
              className="bg-dark-espresso text-white"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                  Submitting...
                </>
              ) : (
                <>
                  <Send className="h-3 w-3 mr-1" /> Submit Viva
                </>
              )}
            </Button>
          </div>
        )}

        {isSubmitted && (
          <Card className="col-span-full border-success">
            <CardHeader>
              <CardTitle className="text-sm">Viva Submitted</CardTitle>
            </CardHeader>
            <CardContent className="flex items-center justify-between">
              <div>
                <p className="text-sm">Your viva has been submitted.</p>
                <p className="text-xs text-muted-foreground">
                  Faculty will evaluate your answers shortly.
                </p>
              </div>
              <CheckCircle2 className="h-5 w-5 text-success" />
            </CardContent>
          </Card>
        )}

        {session.evaluation && (
          <Card className="col-span-full">
            <CardHeader>
              <CardTitle className="text-sm">Evaluation Results</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2">
              <div className="flex items-center gap-2">
                <span className="font-medium">Score:</span>
                <span className="font-mono font-semibold">
                  {session.evaluation.totalScore} / {session.evaluation.maxScore}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-medium">Percentage:</span>
                <span className="font-mono font-semibold">
                  {session.evaluation.percentage}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-medium">Status:</span>
                <span className={`font-semibold ${session.evaluation.passed ? "text-success" : "text-destructive"}`}>
                  {session.evaluation.passed ? "Passed" : "Not passed"}
                </span>
              </div>
              {session.evaluation.feedback && (
                <div className="col-span-full">
                  <p className="text-xs text-muted-foreground">Feedback:</p>
                  <p className="text-sm whitespace-pre-wrap">
                    {session.evaluation.feedback}
                  </p>
                </div>
              )}
              {session.evaluation.missingConcepts && (
                <div className="col-span-full">
                  <p className="text-xs text-muted-foreground">
                    Missing concepts:
                  </p>
                  <p className="text-sm">{session.evaluation.missingConcepts}</p>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </PageShell>
  );
}

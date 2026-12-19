import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ClipboardCheck, Loader2, Star, X } from "lucide-react";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";

interface PendingFeedbackItem {
  labScheduleId: string;
  feedbackFormId: string;
  title: string;
  subjectCode: string;
  subjectName: string;
  facultyName: string;
  feedbackClosesAt: string;
  checkedIn: boolean;
}

function RatingRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 border-b border-border/50">
      <span className="text-xs font-medium">{label}</span>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            className={`h-7 w-7 rounded text-xs font-semibold flex items-center justify-center border transition ${
              value >= n
                ? "bg-[#FF6D24] text-white border-[#FF6D24]"
                : "bg-background text-muted-foreground border-border hover:border-[#FF6D24]"
            }`}
            aria-label={`${label} ${n} star`}
          >
            <Star className="h-3.5 w-3.5" fill={value >= n ? "currentColor" : "none"} />
          </button>
        ))}
      </div>
    </div>
  );
}

export function StudentFeedbackModal() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const isStudent = user?.role === "STUDENT";

  const { data: pendingList = [] } = useQuery<PendingFeedbackItem[]>({
    queryKey: ["student-pending-feedback"],
    queryFn: async () => (await api.get("/portal/student/pending-feedback")).data?.data || [],
    enabled: isStudent,
    refetchInterval: 30_000,
    retry: 1,
  });

  const activeItem = pendingList[0] || null;
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>({});
  const [facultyExplanation, setFacultyExplanation] = useState(5);
  const [conceptUnderstanding, setConceptUnderstanding] = useState(5);
  const [difficulty, setDifficulty] = useState(3);
  const [compilerExperience, setCompilerExperience] = useState(5);
  const [labInfrastructure, setLabInfrastructure] = useState(5);
  const [taskCompletion, setTaskCompletion] = useState<"COMPLETED" | "PARTIAL" | "INCOMPLETE">("COMPLETED");
  const [technicalIssues, setTechnicalIssues] = useState("");
  const [comments, setComments] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedOk, setSubmittedOk] = useState(false);

  useEffect(() => {
    setSubmittedOk(false);
  }, [activeItem?.feedbackFormId]);

  if (!isStudent || !activeItem || dismissedIds[activeItem.feedbackFormId]) {
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await api.post("/portal/student/feedback", {
        labScheduleId: activeItem.labScheduleId,
        feedbackFormId: activeItem.feedbackFormId,
        facultyExplanation,
        conceptUnderstanding,
        difficulty,
        compilerExperience,
        labInfrastructure,
        taskCompletion,
        technicalIssues,
        comments,
      });
      const marked = Boolean(res.data?.data?.attendanceMarked);
      setSubmittedOk(true);
      toast.success(
        marked
          ? "Feedback submitted and attendance marked PRESENT."
          : "Laboratory feedback submitted successfully."
      );
      await queryClient.invalidateQueries({ queryKey: ["student-pending-feedback"] });
      await queryClient.invalidateQueries({ queryKey: ["student-academics"] });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to submit feedback");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Automatic Laboratory Feedback"
    >
      <div className="w-full max-w-lg rounded-2xl border bg-card text-card-foreground shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b px-5 py-3.5 bg-muted/40">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-[#FF6D24]" />
            <div>
              <h2 className="text-sm font-bold">Automatic Laboratory Feedback</h2>
              <p className="text-[11px] text-muted-foreground">
                {activeItem.subjectCode} • {activeItem.title} • {activeItem.facultyName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              setDismissedIds((prev) => ({ ...prev, [activeItem.feedbackFormId]: true }))
            }
            className="rounded p-1 text-muted-foreground hover:text-foreground"
            aria-label="Minimize feedback"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {submittedOk ? (
          <div className="p-6 text-center space-y-3">
            <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto" />
            <div className="text-sm font-semibold">Feedback Recorded</div>
            <p className="text-xs text-muted-foreground">
              Thank you! Your feedback and attendance status have been saved to PostgreSQL.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-3 max-h-[80vh] overflow-y-auto">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
              Your unsaved editor code is preserved safely. Closes at{" "}
              {new Date(activeItem.feedbackClosesAt).toLocaleTimeString("en-IN", {
                timeZone: "Asia/Kolkata",
                hour: "2-digit",
                minute: "2-digit",
              })}{" "}
              IST.
            </div>

            <div>
              <RatingRow
                label="Faculty Explanation"
                value={facultyExplanation}
                onChange={setFacultyExplanation}
              />
              <RatingRow
                label="Concept Understanding"
                value={conceptUnderstanding}
                onChange={setConceptUnderstanding}
              />
              <RatingRow
                label="Program Difficulty (1 Easy - 5 Hard)"
                value={difficulty}
                onChange={setDifficulty}
              />
              <RatingRow
                label="Compiler Experience"
                value={compilerExperience}
                onChange={setCompilerExperience}
              />
              <RatingRow
                label="Lab Infrastructure"
                value={labInfrastructure}
                onChange={setLabInfrastructure}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Task Completion Status</label>
                <select
                  value={taskCompletion}
                  onChange={(e) => setTaskCompletion(e.target.value as any)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5 text-xs"
                >
                  <option value="COMPLETED">Completed</option>
                  <option value="PARTIAL">Partially Completed</option>
                  <option value="INCOMPLETE">Incomplete</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Technical Problems (Optional)</label>
                <input
                  value={technicalIssues}
                  onChange={(e) => setTechnicalIssues(e.target.value)}
                  placeholder="Any compiler or system issue..."
                  className="w-full rounded-md border bg-background px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Suggestions &amp; Comments</label>
              <textarea
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                rows={2}
                placeholder="Share constructive feedback..."
                className="w-full rounded-md border bg-background px-2.5 py-1.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#FF6D24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#e55d19] disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Submit Feedback
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

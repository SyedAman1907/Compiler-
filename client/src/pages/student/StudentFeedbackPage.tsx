import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { MessageSquare, Star, Send, Bug } from "lucide-react";

const CATEGORIES = [
  { key: "FACULTY_TEACHING", label: "Faculty Teaching Feedback" },
  { key: "COMPILER_EXPERIENCE", label: "Compiler Experience Feedback" },
  { key: "PLATFORM_USABILITY", label: "Platform Usability Feedback" },
  { key: "CODING_BATTLE", label: "Coding Battle Feedback" },
  { key: "CONTEST", label: "Contest Feedback" },
  { key: "BUG_REPORT", label: "Bug Report" },
  { key: "FEATURE_SUGGESTION", label: "Feature Suggestion" },
];

export function StudentFeedbackPage() {
  const queryClient = useQueryClient();
  const [category, setCategory] = useState("COMPILER_EXPERIENCE");
  const [rating, setRating] = useState<number>(5);
  const [subject, setSubject] = useState("");
  const [comments, setComments] = useState("");

  const { data: pendingLabs = [] } = useQuery({
    queryKey: ["student-pending-feedback"],
    queryFn: async () => (await api.get("/portal/student/pending-feedback")).data?.data || [],
  });

  const { data: history = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["student-platform-feedback"],
    queryFn: async () => (await api.get("/portal/student/platform-feedback")).data?.data || [],
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post("/portal/student/platform-feedback", {
        category,
        rating: category === "BUG_REPORT" || category === "FEATURE_SUGGESTION" ? null : rating,
        subject,
        comments,
      });
      return res.data?.data;
    },
    onSuccess: () => {
      toast.success("Feedback submitted and saved");
      setSubject("");
      setComments("");
      void queryClient.invalidateQueries({ queryKey: ["student-platform-feedback"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to submit feedback"),
  });

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-5">
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-primary" />
          Student Feedback & Issue Reporting
        </h1>
        <p className="text-xs text-muted-foreground mt-1">
          Submit laboratory, faculty, compiler, battle, contest feedback, bug reports, or feature suggestions.
        </p>
      </div>

      {pendingLabs.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>{pendingLabs.length}</strong> pending laboratory session feedback form(s) available. You can complete them in the pending feedback prompt or directly from your active session reminder.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-xl border border-border bg-card p-5 space-y-4">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <Bug className="h-4 w-4 text-accent" /> Submit Feedback or Report
          </h2>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold">Category</label>
            <select
              aria-label="Feedback category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
            >
              {CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
          </div>

          {category !== "BUG_REPORT" && category !== "FEATURE_SUGGESTION" && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Rating (1–5)</label>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    className={`rounded-md border px-2.5 py-1 text-xs flex items-center gap-1 ${
                      rating >= n ? "border-amber-500 bg-amber-50 text-amber-700 font-semibold" : "border-border"
                    }`}
                  >
                    <Star className="h-3.5 w-3.5" /> {n}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold">Subject / Title</label>
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary..."
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold">Details / Comments</label>
            <textarea
              rows={4}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="Describe your experience, suggestion, or steps to reproduce..."
              className="w-full rounded-md border border-input bg-background p-2.5 text-xs"
            />
          </div>

          <Button
            type="button"
            variant="orange"
            className="w-full"
            disabled={!subject.trim() || !comments.trim() || submitMutation.isPending}
            onClick={() => submitMutation.mutate()}
          >
            <Send className="h-3.5 w-3.5 mr-1.5" />
            {submitMutation.isPending ? "Submitting..." : "Submit Feedback"}
          </Button>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-border bg-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">My Submitted Feedback & Bug Reports</h2>
            <Button type="button" size="sm" variant="ghost" onClick={() => void refetch()}>
              Refresh
            </Button>
          </div>

          {isLoading ? (
            <p className="text-xs text-muted-foreground py-6 text-center">Loading feedback history...</p>
          ) : isError ? (
            <div className="text-xs text-destructive py-6 text-center space-y-2">
              <p>Failed to load feedback history.</p>
              <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            </div>
          ) : history.length === 0 ? (
            <p className="text-xs text-muted-foreground py-6 text-center">
              No general feedback or bug reports submitted yet.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-[520px] overflow-y-auto">
              {history.map((item: any) => (
                <div key={item.id} className="rounded-lg border border-border p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{item.subject}</span>
                    <StatusBadge
                      label={item.status}
                      variant={
                        item.status === "RESOLVED" || item.status === "CLOSED"
                          ? "success"
                          : item.status === "IN_PROGRESS"
                          ? "accent"
                          : "warning"
                      }
                    />
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {item.category}
                    {item.rating ? ` • Rating: ${item.rating}/5` : ""} •{" "}
                    {new Date(item.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                  </div>
                  <p className="text-foreground/90">{item.comments}</p>
                  {item.hodResponse && (
                    <div className="rounded bg-muted/40 p-2 text-[11px]">
                      <strong>HOD / Admin Response:</strong> {item.hodResponse}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default StudentFeedbackPage;

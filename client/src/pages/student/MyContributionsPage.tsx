import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Edit, Plus, Award } from "lucide-react";

export function MyContributionsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["my-contributions"],
    queryFn: async () => {
      const res = await api.get("/community-questions/mine");
      return res.data?.data;
    },
  });

  const summary = data?.summary || {};
  const questions: any[] = data?.questions || [];
  const ledger: any[] = data?.ledger || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">My Contributions</h1>
          <p className="text-xs text-muted-foreground">
            Track submitted questions, HOD review feedback, competition usage, and verified contribution points.
          </p>
        </div>
        <Button asChild variant="orange" size="sm">
          <Link to="/student/contribute-question">
            <Plus className="h-3.5 w-3.5 mr-1.5" /> Contribute Question
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: "Total Contributed", val: summary.total ?? 0 },
          { label: "Published", val: summary.published ?? 0 },
          { label: "Pending Review", val: summary.pendingReview ?? 0 },
          { label: "Changes Requested", val: summary.changesRequested ?? 0 },
          { label: "Battle / Contest Uses", val: `${summary.battleUsageCount ?? 0} / ${summary.contestUsageCount ?? 0}` },
          { label: "Contribution Points", val: summary.contributionPoints ?? 0 },
        ].map((card) => (
          <div key={card.label} className="rounded-lg border border-border bg-card p-3">
            <p className="text-[11px] text-muted-foreground">{card.label}</p>
            <p className="text-lg font-bold">{card.val}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border font-semibold text-sm">Contributed Questions</div>
        {isLoading ? (
          <p className="p-4 text-xs text-muted-foreground">Loading contributions...</p>
        ) : questions.length === 0 ? (
          <p className="p-6 text-xs text-muted-foreground text-center">
            You have not contributed any questions yet.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {questions.map((q) => {
              const editable = q.workflowStatus === "DRAFT" || q.workflowStatus === "CHANGES_REQUESTED";
              return (
                <div key={q.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{q.title}</span>
                      <Badge variant="outline" className="text-[10px]">{q.difficulty}</Badge>
                      <Badge
                        variant={
                          q.workflowStatus === "PUBLISHED"
                            ? "success"
                            : q.workflowStatus === "REJECTED"
                            ? "destructive"
                            : "secondary"
                        }
                        className="text-[10px]"
                      >
                        {q.workflowStatus}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Battle Uses: {q.battleUsageCount} • Contest Uses: {q.contestUsageCount}
                    </p>
                    {q.reviewFeedback && (
                      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                        HOD Feedback: {q.reviewFeedback}
                      </p>
                    )}
                  </div>
                  {editable && (
                    <Button asChild size="sm" variant="outline">
                      <Link to={`/student/contribute-question?edit=${q.id}`}>
                        <Edit className="h-3.5 w-3.5 mr-1" /> Edit
                      </Link>
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {ledger.length > 0 && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border font-semibold text-sm flex items-center gap-2">
            <Award className="h-4 w-4 text-emerald-700" /> Verified Points Ledger
          </div>
          <div className="divide-y divide-border text-xs">
            {ledger.map((l) => (
              <div key={l.id} className="px-4 py-2.5 flex items-center justify-between">
                <span>{l.action.replace(/_/g, " ")}</span>
                <span className="font-mono font-semibold text-emerald-700">+{l.points} pts</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

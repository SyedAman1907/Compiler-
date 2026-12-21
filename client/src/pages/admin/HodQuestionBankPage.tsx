import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MarkdownContent } from "@/components/MarkdownContent";
import { Archive, CheckCircle2, Eye, FlaskConical, Plus, Search, XCircle, AlertTriangle } from "lucide-react";

const TABS = [
  { key: "ALL", label: "All" },
  { key: "PENDING_REVIEW", label: "Pending Student Approvals" },
  { key: "FACULTY", label: "Faculty Contributions" },
  { key: "PUBLISHED", label: "Published" },
  { key: "REJECTED", label: "Rejected" },
  { key: "ARCHIVED", label: "Archived" },
];

export function HodQuestionBankPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("ALL");
  const [difficulty, setDifficulty] = useState("ALL");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");

  const overviewQuery = useQuery({
    queryKey: ["hod-question-bank", tab, difficulty, search],
    queryFn: async () => {
      const res = await api.get("/community-questions/hod/overview", {
        params: { status: tab, difficulty, search },
      });
      return res.data?.data;
    },
  });

  const detailQuery = useQuery({
    queryKey: ["hod-question-detail", selectedId],
    queryFn: async () => {
      const res = await api.get(`/community-questions/hod/${selectedId}`);
      return res.data?.data;
    },
    enabled: Boolean(selectedId),
  });

  const validateMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.post(`/community-questions/${id}/validate`);
      return res.data?.data;
    },
    onSuccess: (d) => {
      if (d?.valid) toast.success(`E2B passed ${d.passedCount}/${d.totalCount} test cases`);
      else toast.error(`E2B failed: ${d?.passedCount}/${d?.totalCount} passed`);
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Validation failed"),
  });

  const reviewMutation = useMutation({
    mutationFn: async (vars: { id: string; action: "APPROVE" | "REQUEST_CHANGES" | "REJECT" | "ARCHIVE" }) => {
      await api.post(`/community-questions/hod/${vars.id}/review`, {
        action: vars.action,
        feedback,
      });
    },
    onSuccess: () => {
      toast.success("Question review recorded");
      setFeedback("");
      setSelectedId(null);
      void queryClient.invalidateQueries({ queryKey: ["hod-question-bank"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Review failed"),
  });

  const counts = overviewQuery.data?.counts || {};
  const questions: any[] = overviewQuery.data?.questions || [];
  const duplicates: any[] = overviewQuery.data?.duplicateAlerts || [];
  const diffDist = overviewQuery.data?.difficultyDistribution || {};
  const detail = detailQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Central Question Bank (HOD)</h1>
          <p className="text-xs text-muted-foreground">
            Review student contributions, audit faculty publications, check duplicates, and manage competition eligibility.
          </p>
        </div>
        <Button asChild variant="orange" size="sm">
          <Link to="/admin/contribute-question">
            <Plus className="h-3.5 w-3.5 mr-1.5" /> Add Question
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: "Total Questions", val: counts.total ?? 0 },
          { label: "Pending Approvals", val: counts.pendingStudentApprovals ?? 0 },
          { label: "Faculty Questions", val: counts.facultyContributions ?? 0 },
          { label: "Published", val: counts.published ?? 0 },
          { label: "Rejected / Archived", val: (counts.rejected ?? 0) + (counts.archived ?? 0) },
          { label: "Easy / Med / Hard", val: `${diffDist.EASY ?? 0} / ${diffDist.MEDIUM ?? 0} / ${diffDist.HARD ?? 0}` },
        ].map((c) => (
          <div key={c.label} className="rounded-lg border border-border bg-card p-3">
            <p className="text-[11px] text-muted-foreground">{c.label}</p>
            <p className="text-lg font-bold">{c.val}</p>
          </div>
        ))}
      </div>

      {duplicates.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{duplicates.length} duplicate question title group(s) detected in Question Bank.</span>
        </div>
      )}

      {/* Tabs & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium ${
                tab === t.key ? "border-emerald-800 bg-emerald-900 text-white" : "border-border bg-card text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title..."
              className="pl-8 pr-3 py-1.5 rounded-md border border-input bg-background text-xs"
            />
          </div>
          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
            className="rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All Difficulties</option>
            <option value="EASY">Easy</option>
            <option value="MEDIUM">Medium</option>
            <option value="HARD">Hard</option>
          </select>
        </div>
      </div>

      {/* Question Table */}
      <div className="rounded-xl border border-border bg-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border text-left text-muted-foreground bg-muted/30">
              <th className="px-3 py-2.5 font-semibold">S.No</th>
              <th className="px-3 py-2.5 font-semibold">Title</th>
              <th className="px-3 py-2.5 font-semibold">Author</th>
              <th className="px-3 py-2.5 font-semibold">Difficulty</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-3 py-2.5 font-semibold text-right">Uses (B/C)</th>
              <th className="px-3 py-2.5 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {questions.map((q, idx) => (
              <tr key={q.id} className="hover:bg-muted/20">
                <td className="px-3 py-2 font-mono">{idx + 1}</td>
                <td className="px-3 py-2 font-medium">{q.title}</td>
                <td className="px-3 py-2 text-muted-foreground">
                  {q.author?.fullName || q.authorRole} {q.author?.registrationNumber ? `(${q.author.registrationNumber})` : ""}
                </td>
                <td className="px-3 py-2"><Badge variant="outline" className="text-[10px]">{q.difficulty}</Badge></td>
                <td className="px-3 py-2"><Badge variant="secondary" className="text-[10px]">{q.workflowStatus}</Badge></td>
                <td className="px-3 py-2 text-right font-mono">{q.battleUsageCount} / {q.contestUsageCount}</td>
                <td className="px-3 py-2 text-right">
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setSelectedId(q.id)}>
                    <Eye className="h-3 w-3 mr-1" /> Review
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Review Drawer */}
      {selectedId && detail && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">{detail.title}</h2>
            <Button size="sm" variant="ghost" onClick={() => setSelectedId(null)}>Close</Button>
          </div>
          <MarkdownContent text={detail.description} />
          {detail.referenceSolution?.code && (
            <div className="rounded-md border border-border bg-muted/30 p-3">
              <p className="text-xs font-semibold mb-1">Private Reference Solution ({detail.referenceSolution.language}):</p>
              <pre className="text-[11px] font-mono overflow-x-auto">{detail.referenceSolution.code}</pre>
            </div>
          )}
          <div className="text-xs">
            <p className="font-semibold mb-1">Configured Test Cases ({detail.testCases?.length || 0}):</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {(detail.testCases || []).map((tc: any, i: number) => (
                <div key={tc.id} className="rounded border border-border p-2 font-mono text-[11px]">
                  <span className="font-sans font-semibold">{tc.isHidden ? "Hidden" : "Public"} #{i + 1}</span>
                  <div>In: {tc.input || "(empty)"}</div>
                  <div>Out: {tc.expectedOutput}</div>
                </div>
              ))}
            </div>
          </div>
          <textarea
            rows={2}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="Optional review feedback or rejection reason..."
            className="w-full rounded-md border border-input bg-background p-2 text-xs"
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => validateMutation.mutate(detail.id)}>
              <FlaskConical className="h-3.5 w-3.5 mr-1" /> Run E2B Validation
            </Button>
            <Button size="sm" variant="orange" onClick={() => reviewMutation.mutate({ id: detail.id, action: "APPROVE" })}>
              <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Approve & Publish
            </Button>
            <Button size="sm" variant="outline" onClick={() => reviewMutation.mutate({ id: detail.id, action: "REQUEST_CHANGES" })}>
              Request Changes
            </Button>
            <Button size="sm" variant="destructive" onClick={() => reviewMutation.mutate({ id: detail.id, action: "REJECT" })}>
              <XCircle className="h-3.5 w-3.5 mr-1" /> Reject
            </Button>
            <Button size="sm" variant="ghost" onClick={() => reviewMutation.mutate({ id: detail.id, action: "ARCHIVE" })}>
              <Archive className="h-3.5 w-3.5 mr-1" /> Archive
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  BookOpen,
  CheckCircle2,
  Circle,
  Clock,
  Code2,
  Plus,
  Star,
  Terminal,
} from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { SearchField } from "@/components/ui/search-field";
import { DataTable, type Column } from "@/components/tables/DataTable";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/feedback/States";

const TABS = [
  { key: "", label: "All Questions" },
  { key: "solved", label: "Solved" },
  { key: "attempted", label: "Attempted" },
  { key: "bookmarked", label: "Bookmarked" },
] as const;

export function PracticeProblemsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [subjectCode, setSubjectCode] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["problems", page, search, difficulty, subjectCode, statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "20");
      if (search.trim()) params.set("search", search.trim());
      if (difficulty) params.set("difficulty", difficulty);
      if (subjectCode) params.set("subjectCode", subjectCode);
      if (statusFilter) params.set("status", statusFilter);
      const res = await api.get(`/problems?${params.toString()}`);
      return res.data?.data;
    },
  });

  const bookmarkMutation = useMutation({
    mutationFn: async (problemId: string) => {
      const res = await api.post(`/portal/practice/${problemId}/bookmark`);
      return res.data?.data;
    },
    onSuccess: (d) => {
      toast.success(d?.bookmarked ? "Added to bookmarks" : "Removed from bookmarks");
      void queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to update bookmark"),
  });

  if (isError) {
    return (
      <ErrorState
        title="Failed to load question bank"
        onRetry={() => refetch()}
      />
    );
  }

  const problems = Array.isArray(data?.problems) ? data.problems : [];
  const totalPages = data?.totalPages || 1;
  const total = data?.total || problems.length;
  const stats = data?.stats || {
    totalQuestions: total,
    solvedQuestions: 0,
    attemptedQuestions: 0,
    totalMarks: 0,
    earnedMarks: 0,
  };

  const columns: Column<any>[] = [
    {
      key: "status",
      header: "Status",
      className: "w-14 text-center",
      render: (p) =>
        p.userStatus === "SOLVED" ? (
          <CheckCircle2 className="h-4 w-4 text-[#087F5B] mx-auto" aria-label="Solved" />
        ) : p.userStatus === "ATTEMPTED" ? (
          <Clock className="h-4 w-4 text-[#E87932] mx-auto" aria-label="Attempted" />
        ) : (
          <Circle className="h-4 w-4 text-muted-foreground/50 mx-auto" aria-label="Unsolved" />
        ),
    },
    {
      key: "num",
      header: "#",
      className: "w-14 font-mono text-xs text-muted-foreground",
      render: (p) => p.questionNumber ?? "—",
    },
    {
      key: "title",
      header: "Question Title",
      render: (p) => (
        <Link
          to={`/student/compiler?problemId=${p.id}`}
          className="font-semibold text-foreground hover:text-primary transition-colors"
        >
          {p.title}
        </Link>
      ),
    },
    {
      key: "subject",
      header: "Subject",
      className: "w-28",
      render: (p) => (
        <StatusBadge
          label={p.subjectCode || p.category || "GENERAL"}
          variant={p.subjectCode === "ML" ? "accent" : "neutral"}
        />
      ),
    },
    {
      key: "difficulty",
      header: "Difficulty",
      className: "w-28",
      render: (p) => (
        <StatusBadge
          label={p.difficulty || "MEDIUM"}
          variant={
            p.difficulty === "EASY"
              ? "success"
              : p.difficulty === "HARD"
              ? "danger"
              : "warning"
          }
        />
      ),
    },
    {
      key: "acceptance",
      header: "Acceptance",
      className: "w-24 text-right",
      render: (p) => (
        <span className="text-xs text-muted-foreground font-mono">
          {typeof p.acceptanceRate === "number" ? `${p.acceptanceRate}%` : "—"}
        </span>
      ),
    },
    {
      key: "marks",
      header: "Marks",
      className: "w-20 text-right",
      render: (p) => (
        <span className="text-xs font-mono font-medium">{p.marks || p.points || 10}</span>
      ),
    },
    {
      key: "action",
      header: "Actions",
      className: "w-40 text-right",
      render: (p) => (
        <div className="inline-flex items-center justify-end gap-2">
          <Button asChild variant="outline" size="sm" className="h-9 px-3 text-xs">
            <Link to={`/student/compiler?problemId=${p.id}`}>
              <Code2 className="h-3.5 w-3.5 mr-1.5" />
              {p.userStatus === "SOLVED"
                ? "Solve Again"
                : p.userStatus === "ATTEMPTED"
                ? "Continue"
                : "Solve"}
            </Link>
          </Button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              bookmarkMutation.mutate(p.id);
            }}
            disabled={bookmarkMutation.isPending}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-card hover:bg-secondary/60 transition-colors"
            aria-label={p.bookmarked ? "Remove bookmark" : "Bookmark"}
            title={p.bookmarked ? "Remove bookmark" : "Bookmark"}
          >
            <Star
              className={
                p.bookmarked
                  ? "h-4 w-4 fill-[#E87932] text-[#E87932]"
                  : "h-4 w-4 text-muted-foreground"
              }
            />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2 text-foreground">
            <BookOpen className="h-5 w-5 text-primary" />
            Question Bank
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Laboratory and practice coding problems with real acceptance rates and submission tracking.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" className="h-10">
            <Link to="/student/contribute-question">
              <Plus className="h-4 w-4 mr-1.5" />
              Contribute Question
            </Link>
          </Button>
          <Button asChild variant="orange" className="h-10">
            <Link to="/student/compiler">
              <Terminal className="h-4 w-4 mr-1.5" />
              Open IDE
            </Link>
          </Button>
        </div>
      </div>

      {/* Compact Statistics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-border bg-card p-3.5">
          <p className="text-xs text-muted-foreground">Total Questions</p>
          <p className="text-xl font-bold font-mono mt-0.5">{stats.totalQuestions}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3.5">
          <p className="text-xs text-muted-foreground">Solved Questions</p>
          <p className="text-xl font-bold font-mono text-[#087F5B] mt-0.5">{stats.solvedQuestions}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3.5">
          <p className="text-xs text-muted-foreground">Attempted Questions</p>
          <p className="text-xl font-bold font-mono text-[#E87932] mt-0.5">{stats.attemptedQuestions}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3.5">
          <p className="text-xs text-muted-foreground">Marks Earned</p>
          <p className="text-xl font-bold font-mono mt-0.5">
            {stats.earnedMarks} / {stats.totalMarks}
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
        {TABS.map((t) => {
          const active = statusFilter === t.key;
          return (
            <button
              key={t.key || "all"}
              type="button"
              onClick={() => {
                setStatusFilter(t.key);
                setPage(1);
              }}
              className={`h-9 rounded-md px-3.5 text-xs font-semibold transition-colors ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-card border border-border text-foreground hover:bg-secondary/60"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Search & Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center">
        <div className="lg:col-span-6">
          <SearchField
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search questions by title or description..."
            className="w-full"
          />
        </div>
        <div className="lg:col-span-3">
          <select
            value={subjectCode}
            onChange={(e) => {
              setSubjectCode(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by subject"
            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">All Subjects</option>
            <option value="ML">Machine Learning (ML)</option>
            <option value="CNS">CNS</option>
          </select>
        </div>
        <div className="lg:col-span-3">
          <select
            value={difficulty}
            onChange={(e) => {
              setDifficulty(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by difficulty"
            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">All Difficulties</option>
            <option value="EASY">Easy</option>
            <option value="MEDIUM">Medium</option>
            <option value="HARD">Hard</option>
          </select>
        </div>
      </div>

      {/* Question Table */}
      <DataTable
        columns={columns}
        data={problems}
        loading={isLoading}
        emptyTitle="No questions found"
        emptyDescription="Try clearing your search or adjusting the difficulty/subject filters."
        rowKey={(p) => p.id}
      />

      {/* Compact Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
          <span>
            Page {page} of {totalPages} • {total} total questions
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

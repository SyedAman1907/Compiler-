import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { BookOpen, CheckCircle2, Circle, Clock, Code2, Star, Terminal } from "lucide-react";
import { api } from "@/services/api";
import { SearchField } from "@/components/ui/search-field";
import { DataTable, type Column } from "@/components/tables/DataTable";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/feedback/States";

export function PracticeProblemsPage() {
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

  if (isError) {
    return (
      <ErrorState
        title="Failed to load problem library"
        onRetry={() => refetch()}
      />
    );
  }

  const problems = Array.isArray(data?.problems) ? data.problems : [];
  const totalPages = data?.totalPages || 1;
  const total = data?.total || problems.length;

  const columns: Column<any>[] = [
    {
      key: "status",
      header: "Status",
      className: "w-14",
      render: (p) =>
        p.userStatus === "SOLVED" ? (
          <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-label="Solved" />
        ) : p.userStatus === "ATTEMPTED" ? (
          <Clock className="h-4 w-4 text-amber-500" aria-label="Attempted" />
        ) : (
          <Circle className="h-4 w-4 text-muted-foreground/40" aria-label="Unsolved" />
        ),
    },
    {
      key: "num",
      header: "#",
      className: "w-12 font-mono text-xs text-muted-foreground",
      render: (p) => p.questionNumber ?? "—",
    },
    {
      key: "title",
      header: "Question",
      render: (p) => (
        <Link
          to={`/student/compiler?problemId=${p.id}`}
          onClick={(e) => {
            const el = document.documentElement;
            const req = el.requestFullscreen || (el as any).webkitRequestFullscreen || (el as any).msRequestFullscreen;
            if (req) {
              void req.call(el).catch(() => {});
            }
          }}
          className="font-semibold text-foreground hover:text-accent transition-colors"
        >
          {p.title}
        </Link>
      ),
    },
    {
      key: "subject",
      header: "Subject",
      render: (p) => (
        <StatusBadge
          label={p.subjectCode || p.category || "LAB"}
          variant={p.subjectCode === "ML" ? "accent" : "neutral"}
        />
      ),
    },
    {
      key: "difficulty",
      header: "Difficulty",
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
      render: (p) => (
        <span className="text-xs text-muted-foreground font-mono">
          {typeof p.acceptanceRate === "number" ? `${p.acceptanceRate}%` : "—"}
        </span>
      ),
    },
    {
      key: "marks",
      header: "Marks",
      render: (p) => <span className="text-xs font-medium">{p.marks || p.points || 10}</span>,
    },
    {
      key: "action",
      header: "Solve",
      className: "text-right",
      render: (p) => (
        <>
          <Button asChild variant="outline" size="sm">
            <Link
              to={`/student/compiler?problemId=${p.id}`}
              onClick={(e) => {
                const el = document.documentElement;
                const req = el.requestFullscreen || (el as any).webkitRequestFullscreen || (el as any).msRequestFullscreen;
                if (req) {
                  void req.call(el).catch(() => {});
                }
              }}
            >
              <Code2 className="h-3.5 w-3.5 mr-1.5" />
              {p.userStatus === "SOLVED" ? "Review" : p.userStatus === "ATTEMPTED" ? "Continue" : "Solve"}
            </Link>
          </Button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              void api.post(`/practice/${p.id}/bookmark`);
            }}
            className="h-8 w-8 rounded border border-input hover:bg-accent p-0"
            aria-label={p.bookmarked ? "Remove bookmark" : "Bookmark"}
          >
            <Star className={p.bookmarked ? "h-3.5 w-3.5 fill-yellow-400" : "h-3.5 w-3.5 text-muted-foreground"} />
          </button>
        </>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-accent" />
            Problem Library
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Laboratory &amp; practice questions with real acceptance metrics and direct IDE launch
          </p>
        </div>
        <Button asChild variant="orange" size="sm">
          <Link
            to="/student/compiler"
            onClick={(e) => {
              const el = document.documentElement;
              const req = el.requestFullscreen || (el as any).webkitRequestFullscreen || (el as any).msRequestFullscreen;
              if (req) {
                void req.call(el).catch(() => {});
              }
            }}
          >
            <Terminal className="h-3.5 w-3.5 mr-1.5" />
            Interactive Sandbox
          </Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <SearchField
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search questions..."
          className="w-full sm:w-64"
        />
        <select
          value={subjectCode}
          onChange={(e) => {
            setSubjectCode(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by subject"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Subjects</option>
          <option value="ML">Machine Learning (ML)</option>
          <option value="CNS">CNS</option>
        </select>
        <select
          value={difficulty}
          onChange={(e) => {
            setDifficulty(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by difficulty"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Difficulties</option>
          <option value="EASY">Easy</option>
          <option value="MEDIUM">Medium</option>
          <option value="HARD">Hard</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by completion status"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Status</option>
          <option value="solved">Solved</option>
          <option value="attempted">Attempted</option>
          <option value="unsolved">Unsolved</option>
        </select>
      </div>

      <DataTable
        columns={columns}
        data={problems}
        rowKey={(p) => p.id}
        loading={isLoading}
        emptyTitle="No practice questions available yet."
        emptyDescription="No practice questions available yet. You can use the coding workspace to practice."
        page={data?.page || 1}
        totalPages={totalPages}
        totalItems={total}
        onPageChange={setPage}
      />
    </div>
  );
}

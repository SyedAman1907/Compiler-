import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { BookOpen, Code2, Terminal } from "lucide-react";
import { api } from "@/services/api";
import { SearchField } from "@/components/ui/search-field";
import { DataTable, type Column } from "@/components/tables/DataTable";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/feedback/States";

export function PracticeProblemsPage() {
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["problems", page, search, difficulty],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "20");
      if (search.trim()) params.set("search", search.trim());
      if (difficulty) params.set("difficulty", difficulty);
      const res = await api.get(`/problems?${params.toString()}`);
      return res.data?.data;
    },
  });

  if (isError) {
    return (
      <ErrorState
        title="Failed to load practice problems"
        onRetry={() => refetch()}
      />
    );
  }

  const problems = Array.isArray(data?.problems)
    ? data.problems
    : Array.isArray(data)
    ? data
    : [];
  const totalPages = data?.totalPages || 1;
  const total = data?.total || problems.length;

  const columns: Column<any>[] = [
    {
      key: "title",
      header: "Problem",
      render: (p) => (
        <div>
          <Link
            to={`/student/compiler?problemId=${p.id}`}
            className="font-semibold text-foreground hover:text-accent transition-colors"
          >
            {p.title}
          </Link>
          {p.category && (
            <p className="text-xs text-muted-foreground">{p.category}</p>
          )}
        </div>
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
      key: "points",
      header: "Points",
      render: (p) => <span className="text-xs font-medium">{p.points || 100}</span>,
    },
    {
      key: "action",
      header: "Solve",
      className: "text-right",
      render: (p) => (
        <Button asChild variant="outline" size="sm">
          <Link to={`/student/compiler?problemId=${p.id}`}>
            <Code2 className="h-3.5 w-3.5 mr-1.5" />
            Solve
          </Link>
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-accent" />
            Practice Problems
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Sharpen algorithms and laboratory coding skills in isolated practice mode
          </p>
        </div>
        <Button asChild variant="orange" size="sm">
          <Link to="/student/compiler">
            <Terminal className="h-3.5 w-3.5 mr-1.5" />
            Free-form Compiler
          </Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SearchField
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search problems..."
          className="w-full sm:w-72"
        />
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
      </div>

      <DataTable
        columns={columns}
        data={problems}
        rowKey={(p) => p.id}
        loading={isLoading}
        page={page}
        totalPages={totalPages}
        totalItems={total}
        onPageChange={setPage}
        emptyTitle="No practice problems published yet"
        emptyDescription="Faculty or HOD can publish problems from the Question Bank. You can still use the Free-form Compiler anytime."
      />
    </div>
  );
}

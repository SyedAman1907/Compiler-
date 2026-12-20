"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Plus, Search } from "lucide-react";
import { api } from "@/services/api";

export function AdminBattleQuestionBankPage() {
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .get("/api/battles/questions")
      .then((res) => {
        setQuestions(res.data?.data?.questions || res.data?.data || []);
        setLoading(false);
      })
      .catch((err) => {
        setError(err?.response?.data?.message || "Failed to load battle questions");
        setLoading(false);
      });
  }, []);

  const filtered = questions.filter(
    (q) =>
      !search ||
      q.title?.toLowerCase().includes(search.toLowerCase()) ||
      q.problemId?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <PageShell title="Battle Question Bank" subtitle="Manage approved questions for coding battles">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : error ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          {error}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl font-bold tracking-tight">Battle Question Bank</h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                Approved questions for coding battles
              </p>
            </div>
            <Button variant="orange" size="sm" asChild>
              <button>
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                Add Question
              </button>
            </Button>
          </div>

          <div className="relative w-72">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search questions..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 w-full rounded border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          <div className="rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead>Difficulty</TableHead>
                  <TableHead>Marks</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-24">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center">
                      <p className="text-muted-foreground text-sm">No battle questions found.</p>
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((q: any) => (
                    <TableRow key={q.id || q.questionId || q.battleQuestionId}>
                      <TableCell className="font-mono text-xs">{q.id || q.questionId || q.battleQuestionId}</TableCell>
                      <TableCell className="font-medium">{q.title}</TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="outline">{q.difficulty || "MEDIUM"}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">{q.marks || q.maxMarks || 10}</TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="success">{q.isPublished ? "Published" : "Draft"}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center gap-1">
                          <Button size="sm" variant="outline" asChild>
                            <button>Edit</button>
                          </Button>
                          <Button size="sm" variant="outline" asChild>
                            <button>Delete</button>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </PageShell>
  );
}

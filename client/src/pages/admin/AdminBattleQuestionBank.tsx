"use client";

import { useCallback, useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Search, CheckCircle2, XCircle } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

export function AdminBattleQuestionBankPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    api
      .get("/battles/questions")
      .then((res) => {
        const list = res.data?.data?.questions || res.data?.data || [];
        setQuestions(Array.isArray(list) ? list : []);
        setError(null);
      })
      .catch((err) => {
        setError(err?.response?.data?.error || err?.response?.data?.message || "Failed to load battle questions");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleApproval = async (q: any) => {
    const next = !q.isApproved;
    setTogglingId(q.id);
    try {
      await api.patch(`/battles/questions/${q.id}`, { isApproved: next });
      setQuestions((prev) => prev.map((x) => (x.id === q.id ? { ...x, isApproved: next } : x)));
      toast.success(next ? "Question approved for battles" : "Question removed from battles");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to update question");
    } finally {
      setTogglingId(null);
    }
  };

  const filtered = questions.filter(
    (q) => !search || q.title?.toLowerCase().includes(search.toLowerCase())
  );

  const approvedCount = questions.filter((q) => q.isApproved).length;

  return (
    <PageShell title="Battle Question Bank" subtitle="Approve the questions that can be used in coding battles">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center gap-3 py-20 text-muted-foreground text-sm">
          <p>{error}</p>
          <Button variant="outline" size="sm" onClick={load}>
            Retry
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-xl font-bold tracking-tight">Battle Question Bank</h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                {approvedCount} of {questions.length} question{questions.length === 1 ? "" : "s"} approved for battles
              </p>
            </div>
          </div>

          {approvedCount === 0 && (
            <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-3 text-sm text-yellow-800">
              No questions are approved yet. Battles cannot start until at least one question is approved here.
            </div>
          )}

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
                  <TableHead>Title</TableHead>
                  <TableHead>Difficulty</TableHead>
                  <TableHead>Marks</TableHead>
                  <TableHead>Test Cases</TableHead>
                  <TableHead>Publication</TableHead>
                  <TableHead>Battle Approval</TableHead>
                  <TableHead className="w-40">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center">
                      <p className="text-muted-foreground text-sm">No questions found.</p>
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((q: any) => (
                    <TableRow key={q.id}>
                      <TableCell className="font-medium">{q.title}</TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="outline">{q.difficulty || "MEDIUM"}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">{q.marks ?? q.maxMarks ?? 10}</TableCell>
                      <TableCell className="text-xs">{q.testCasesCount ?? 0}</TableCell>
                      <TableCell className="text-xs">
                        <Badge variant={q.isPublished ? "success" : "secondary"}>
                          {q.isPublished ? "Published" : "Draft"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant={q.isApproved ? "success" : "destructive"}>
                          {q.isApproved ? "Approved" : "Not approved"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant={q.isApproved ? "outline" : "default"}
                          disabled={togglingId === q.id}
                          onClick={() => toggleApproval(q)}
                        >
                          {q.isApproved ? (
                            <>
                              <XCircle className="h-3.5 w-3.5 mr-1" /> Unapprove
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Approve
                            </>
                          )}
                        </Button>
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

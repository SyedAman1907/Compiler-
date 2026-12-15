"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Loader2, Plus, FileText, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function FacultyQuestionBank() {
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<any[]>([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    api.get("/faculty/question-bank")
      .then((res) => setQuestions(res.data.data || []))
      .catch(() => setQuestions([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered = questions.filter((q) =>
    q.title?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <PageShell title="Question Bank" subtitle="Manage programming questions for lab sessions">
      <div className="flex items-center justify-between mb-4">
        <div className="relative w-64">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search questions..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded border border-input bg-background px-3 py-2 pl-9 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
        <Button asChild>
          <a href="/faculty/question-bank/create">
            <Plus className="mr-2 h-4 w-4" /> Add Question
          </a>
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No questions found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead className="w-1/5">Difficulty</TableHead>
                <TableHead className="w-1/5">Language</TableHead>
                <TableHead className="w-1/5">Test Cases</TableHead>
                <TableHead className="w-1/4">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((q) => (
                <TableRow key={q.id}>
                  <TableCell className="font-medium">{q.title}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{q.difficulty || "Medium"}</Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{q.language || "—"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{q.testCases?.length || 0}</TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" asChild variant="outline">
                        <a href={`/faculty/question-bank/${q.id}`}>View</a>
                      </Button>
                      <Button size="sm" asChild variant="outline">
                        <a href={`/faculty/question-bank/${q.id}/edit`}>Edit</a>
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => {}}>
                        Delete
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}

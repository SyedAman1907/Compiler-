"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, FileText, Plus, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminQuestionBank() {
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<any[]>([]);

  useEffect(() => {
    api.get("/admin/question-bank")
      .then((res) => setQuestions(res.data.data || []))
      .catch(() => setQuestions([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Institutional Question Bank" subtitle="Central repository of programming questions">
      <div className="flex items-center justify-between mb-4">
        <Button asChild>
          <a href="/admin/question-bank/create">
            <Plus className="mr-2 h-4 w-4" /> Import Questions
          </a>
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : questions.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No questions in the bank.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead className="w-1/5">Difficulty</TableHead>
                <TableHead className="w-1/5">Language</TableHead>
                <TableHead className="w-1/4">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {questions.map((q) => (
                <TableRow key={q.id}>
                  <TableCell className="font-medium">{q.title}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{q.subject}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{q.difficulty}</Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{q.language}</TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" asChild variant="outline">
                        <a href={`/admin/question-bank/${q.id}`}>View</a>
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

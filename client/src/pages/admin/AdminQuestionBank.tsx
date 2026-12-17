"use client";

import { PageShell } from "@/components/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CheckCircle2, Loader2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

export function AdminQuestionBank() {
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<any[]>([]);

  const load = useCallback(() => {
    setLoading(true);
    api
      .get("/admin/question-bank")
      .then((res) => setQuestions(res.data.data || []))
      .catch(() => {
        setQuestions([]);
        toast.error("Failed to load institutional question bank");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function togglePublish(q: any) {
    try {
      await api.patch(`/admin/question-bank/${q.id}`, { isPublished: !q.isPublished });
      toast.success(q.isPublished ? "Moved to draft" : "Published");
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update");
    }
  }

  async function remove(id: string) {
    try {
      await api.delete(`/admin/question-bank/${id}`);
      toast.success("Deleted");
      setQuestions((prev) => prev.filter((item) => item.id !== id));
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to delete");
    }
  }

  return (
    <PageShell title="Institutional Question Bank" subtitle="Central repository of ML & CNS laboratory programs">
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
                <TableHead>Difficulty</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {questions.map((q) => (
                <TableRow key={q.id}>
                  <TableCell className="font-medium">{q.title}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{q.subjectCode || "—"}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{q.difficulty}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={q.isPublished ? "default" : "outline"}>
                      {q.isPublished ? "Published" : "Draft"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => void togglePublish(q)}>
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                        {q.isPublished ? "Unpublish" : "Publish"}
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => void remove(q.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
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

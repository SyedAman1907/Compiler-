"use client";

import { PageShell } from "@/components/PageShell";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Loader2, Plus, Search, CheckCircle2, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

export function FacultyQuestionBank() {
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("ALL");
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    title: "",
    subjectCode: "ML",
    difficulty: "MEDIUM",
    marks: 10,
    description: "",
    outputFormat: "",
    isPublished: false,
  });

  const loadQuestions = useCallback(() => {
    setLoading(true);
    api
      .get("/faculty/question-bank")
      .then((res) => setQuestions(res.data.data || []))
      .catch(() => {
        setQuestions([]);
        toast.error("Failed to load question bank");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadQuestions();
  }, [loadQuestions]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim() || !form.description.trim()) {
      toast.error("Title and description are required");
      return;
    }
    setSaving(true);
    try {
      await api.post("/faculty/question-bank", form);
      toast.success("Program added");
      setShowCreate(false);
      setForm({
        title: "",
        subjectCode: "ML",
        difficulty: "MEDIUM",
        marks: 10,
        description: "",
        outputFormat: "",
        isPublished: false,
      });
      loadQuestions();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to add program");
    } finally {
      setSaving(false);
    }
  }

  async function handleTogglePublish(q: any) {
    try {
      await api.patch(`/faculty/question-bank/${q.id}`, { isPublished: !q.isPublished });
      toast.success(q.isPublished ? "Unpublished (moved to draft)" : "Published to students");
      loadQuestions();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update status");
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.delete(`/faculty/question-bank/${id}`);
      toast.success("Program deleted");
      setQuestions((prev) => prev.filter((item) => item.id !== id));
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to delete program");
    }
  }

  const filtered = questions.filter((q) => {
    const matchesSearch = q.title?.toLowerCase().includes(search.toLowerCase());
    const matchesSub = subjectFilter === "ALL" || q.subjectCode === subjectFilter;
    return matchesSearch && matchesSub;
  });

  return (
    <PageShell title="Laboratory Program Library" subtitle="Review draft programs, publish to students, or add custom lab programs">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search programs..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded border border-input bg-background px-3 py-2 pl-9 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="rounded border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="ALL">All Subjects</option>
            <option value="ML">ML Lab</option>
            <option value="CNS">CNS Lab</option>
          </select>
        </div>
        <Button onClick={() => setShowCreate(true)}>
          <Plus className="mr-2 h-4 w-4" /> Add Program
        </Button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="mb-6 rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Create Laboratory Program</h3>
            <button type="button" onClick={() => setShowCreate(false)}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              placeholder="Program Title"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="sm:col-span-2 rounded border border-input bg-background px-3 py-2 text-sm"
            />
            <select
              value={form.subjectCode}
              onChange={(e) => setForm({ ...form, subjectCode: e.target.value })}
              className="rounded border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="ML">Machine Learning (ML)</option>
              <option value="CNS">Cryptography & Security (CNS)</option>
            </select>
            <select
              value={form.difficulty}
              onChange={(e) => setForm({ ...form, difficulty: e.target.value })}
              className="rounded border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="EASY">EASY</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HARD">HARD</option>
            </select>
          </div>
          <textarea
            placeholder="Aim, problem statement, and starter instructions..."
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={form.isPublished}
                onChange={(e) => setForm({ ...form, isPublished: e.target.checked })}
              />
              Publish immediately to assigned students
            </label>
            <Button type="submit" disabled={saving} size="sm">
              {saving ? "Saving..." : "Save Program"}
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No laboratory programs found.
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
              {filtered.map((q) => (
                <TableRow key={q.id}>
                  <TableCell className="font-medium">{q.title}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{q.subjectCode || "—"}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{q.difficulty || "MEDIUM"}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={q.isPublished ? "default" : "outline"}>
                      {q.isPublished ? "Published" : "Draft (Faculty Review)"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => void handleTogglePublish(q)}>
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                        {q.isPublished ? "Unpublish" : "Publish"}
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => void handleDelete(q.id)}>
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

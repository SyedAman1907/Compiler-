"use client";

import { PageShell } from "@/components/PageShell";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2, Plus, Search, CheckCircle2, Trash2, X, Eye, Copy, Send } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

const EMPTY_FORM = {
  title: "",
  subjectCode: "ML",
  difficulty: "MEDIUM",
  marks: 10,
  description: "",
  inputFormat: "",
  outputFormat: "",
  constraints: "",
  isPublished: false,
};

export function FacultyQuestionBank() {
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("ALL");
  const [showCreate, setShowCreate] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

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

  async function submitProgram(publishNow: boolean) {
    if (!form.title.trim() || !form.description.trim()) {
      toast.error("Title and problem description are required");
      return;
    }
    setSaving(true);
    try {
      await api.post("/faculty/question-bank", { ...form, isPublished: publishNow });
      toast.success(publishNow ? "Program published directly to assigned students" : "Saved as draft");
      setShowCreate(false);
      setForm(EMPTY_FORM);
      loadQuestions();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to save program");
    } finally {
      setSaving(false);
    }
  }

  async function handleTogglePublish(q: any) {
    try {
      await api.patch(`/faculty/question-bank/${q.id}`, { isPublished: !q.isPublished });
      toast.success(q.isPublished ? "Unpublished (moved to draft)" : "Published directly to students");
      loadQuestions();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update status");
    }
  }

  async function handleDuplicate(q: any) {
    try {
      await api.post("/faculty/question-bank", {
        title: `${q.title} (Copy)`,
        subjectCode: q.subjectCode || "ML",
        difficulty: q.difficulty || "MEDIUM",
        marks: q.marks || 10,
        description: q.description || "",
        inputFormat: q.inputFormat || "",
        outputFormat: q.outputFormat || "",
        constraints: q.constraints || "",
        isPublished: false,
      });
      toast.success("Duplicated as draft");
      loadQuestions();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to duplicate program");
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
    <PageShell
      title="Laboratory Program Library"
      subtitle="Create, preview, and publish ML & CNS programs directly to assigned students (no HOD approval required)"
    >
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
          <Plus className="mr-2 h-4 w-4" /> Create Program
        </Button>
      </div>

      {showCreate && (
        <div className="mb-6 rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Create Laboratory Program</h3>
            <button type="button" onClick={() => setShowCreate(false)}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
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
              <option value="CNS">Cryptography &amp; Security (CNS)</option>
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
            <input
              type="number"
              min={1}
              max={100}
              placeholder="Marks"
              value={form.marks}
              onChange={(e) => setForm({ ...form, marks: Number(e.target.value) || 10 })}
              className="rounded border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <textarea
            placeholder="Aim & Problem Statement (supports Markdown)"
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <textarea
              placeholder="Input Format"
              rows={2}
              value={form.inputFormat}
              onChange={(e) => setForm({ ...form, inputFormat: e.target.value })}
              className="rounded border border-input bg-background px-3 py-2 text-xs"
            />
            <textarea
              placeholder="Output Format"
              rows={2}
              value={form.outputFormat}
              onChange={(e) => setForm({ ...form, outputFormat: e.target.value })}
              className="rounded border border-input bg-background px-3 py-2 text-xs"
            />
            <textarea
              placeholder="Constraints"
              rows={2}
              value={form.constraints}
              onChange={(e) => setForm({ ...form, constraints: e.target.value })}
              className="rounded border border-input bg-background px-3 py-2 text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setPreviewData(form);
                setPreviewOpen(true);
              }}
            >
              <Eye className="mr-1.5 h-3.5 w-3.5" /> Preview
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => void submitProgram(false)}
            >
              Save Draft
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={() => void submitProgram(true)}
            >
              <Send className="mr-1.5 h-3.5 w-3.5" />
              {saving ? "Publishing..." : "Publish Now"}
            </Button>
          </div>
        </div>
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
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Difficulty</TableHead>
                <TableHead>Marks</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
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
                  <TableCell className="text-xs">{q.marks || 10}</TableCell>
                  <TableCell>
                    <Badge variant={q.isPublished ? "default" : "outline"}>
                      {q.isPublished ? "Published" : "Draft"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1.5 flex-wrap">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setPreviewData(q);
                          setPreviewOpen(true);
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void handleTogglePublish(q)}>
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                        {q.isPublished ? "Unpublish" : "Publish"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void handleDuplicate(q)}>
                        <Copy className="h-3.5 w-3.5" />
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

      {/* LeetCode-style Preview Dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span>{previewData?.title || "Untitled Program"}</span>
              <Badge variant="secondary">{previewData?.difficulty || "MEDIUM"}</Badge>
              <Badge variant="outline">{previewData?.subjectCode || "ML"}</Badge>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div>
              <h4 className="font-semibold text-xs uppercase text-muted-foreground mb-1">Description</h4>
              <p className="whitespace-pre-wrap">{previewData?.description || "No description provided."}</p>
            </div>
            {previewData?.inputFormat && (
              <div>
                <h4 className="font-semibold text-xs uppercase text-muted-foreground mb-1">Input Format</h4>
                <pre className="rounded bg-muted p-2.5 text-xs whitespace-pre-wrap">{previewData.inputFormat}</pre>
              </div>
            )}
            {previewData?.outputFormat && (
              <div>
                <h4 className="font-semibold text-xs uppercase text-muted-foreground mb-1">Output Format</h4>
                <pre className="rounded bg-muted p-2.5 text-xs whitespace-pre-wrap">{previewData.outputFormat}</pre>
              </div>
            )}
            {previewData?.constraints && (
              <div>
                <h4 className="font-semibold text-xs uppercase text-muted-foreground mb-1">Constraints</h4>
                <pre className="rounded bg-muted p-2.5 text-xs whitespace-pre-wrap">{previewData.constraints}</pre>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}

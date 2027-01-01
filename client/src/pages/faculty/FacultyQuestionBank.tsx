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
import { Loader2, Plus, Search, CheckCircle2, Trash2, X, Eye, Copy, Send, Edit } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

interface TestCaseDraft {
  input: string;
  expectedOutput: string;
  explanation?: string;
  isHidden: boolean;
  marks: string;
}

const ALL_LANGUAGES = ["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"] as const;

interface ProgramFormState {
  id?: string;
  title: string;
  subjectCode: string;
  difficulty: string;
  maxMarks: string;
  description: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string;
  supportedLanguages: string[];
  evaluationMethod: string;
  evaluationTolerance: string;
  testCases: TestCaseDraft[];
}

const EMPTY_FORM: ProgramFormState = {
  title: "",
  subjectCode: "ML",
  difficulty: "MEDIUM",
  maxMarks: "10",
  description: "",
  inputFormat: "",
  outputFormat: "",
  constraints: "",
  supportedLanguages: ["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
  evaluationMethod: "EXACT",
  evaluationTolerance: "0.01",
  testCases: [
    { input: "", expectedOutput: "", explanation: "", isHidden: false, marks: "5" },
    { input: "", expectedOutput: "", explanation: "", isHidden: true, marks: "5" },
  ],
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
  const [form, setForm] = useState<ProgramFormState>(EMPTY_FORM);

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

  // Live marks distribution calculation
  const maxMarksNum = Math.max(0, Number(form.maxMarks) || 0);
  const publicMarks = form.testCases
    .filter((tc) => !tc.isHidden)
    .reduce((acc, tc) => acc + Math.max(0, Number(tc.marks) || 0), 0);
  const hiddenMarks = form.testCases
    .filter((tc) => tc.isHidden)
    .reduce((acc, tc) => acc + Math.max(0, Number(tc.marks) || 0), 0);
  const totalAllocated = Math.round((publicMarks + hiddenMarks) * 100) / 100;
  const remainingMarks = Math.round((maxMarksNum - totalAllocated) * 100) / 100;
  const hasNegative = form.testCases.some((tc) => Number(tc.marks) < 0);
  const marksValidForPublish =
    maxMarksNum > 0 &&
    form.testCases.length > 0 &&
    !hasNegative &&
    Math.abs(remainingMarks) <= 0.01 &&
    form.testCases.every((tc) => tc.expectedOutput.trim().length > 0);

  function addTestCase(isHidden: boolean) {
    setForm((prev) => ({
      ...prev,
      testCases: [
        ...prev.testCases,
        { input: "", expectedOutput: "", explanation: "", isHidden, marks: String(Math.max(0, remainingMarks)) },
      ],
    }));
  }

  function updateTestCase(idx: number, patch: Partial<TestCaseDraft>) {
    setForm((prev) => ({
      ...prev,
      testCases: prev.testCases.map((tc, i) => (i === idx ? { ...tc, ...patch } : tc)),
    }));
  }

  function removeTestCase(idx: number) {
    setForm((prev) => ({
      ...prev,
      testCases: prev.testCases.filter((_, i) => i !== idx),
    }));
  }

  function toggleLang(lang: string) {
    setForm((prev) => {
      const exists = prev.supportedLanguages.includes(lang);
      const next = exists
        ? prev.supportedLanguages.filter((l) => l !== lang)
        : [...prev.supportedLanguages, lang];
      return { ...prev, supportedLanguages: next.length > 0 ? next : [lang] };
    });
  }

  async function submitProgram(publishNow: boolean) {
    if (!form.title.trim() || !form.description.trim()) {
      toast.error("Title and problem description are required");
      return;
    }
    if (hasNegative) {
      toast.error("Test case marks cannot be negative");
      return;
    }
    if (publishNow && !marksValidForPublish) {
      toast.error(
        `Total allocated marks (${totalAllocated.toFixed(2)}) must equal maximum marks (${maxMarksNum.toFixed(
          2
        )}) and all test cases must have expected output before publishing.`
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        subjectCode: form.subjectCode,
        difficulty: form.difficulty,
        maxMarks: maxMarksNum,
        marks: Math.round(maxMarksNum),
        description: form.description.trim(),
        inputFormat: form.inputFormat,
        outputFormat: form.outputFormat,
        constraints: form.constraints,
        supportedLanguages: form.supportedLanguages,
        evaluationMethod: form.evaluationMethod,
        evaluationTolerance: Number(form.evaluationTolerance) || 0.01,
        testCases: form.testCases.map((tc) => ({
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          explanation: tc.explanation?.trim() || null,
          isHidden: tc.isHidden,
          marks: Number(tc.marks) || 0,
        })),
        isPublished: publishNow,
      };

      if (form.id) {
        await api.patch(`/faculty/question-bank/${form.id}`, payload);
        toast.success(publishNow ? "Program updated and published directly" : "Draft updated");
      } else {
        await api.post("/faculty/question-bank", payload);
        toast.success(publishNow ? "Program published directly to students" : "Saved as draft");
      }
      setShowCreate(false);
      setForm(EMPTY_FORM);
      loadQuestions();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || "Failed to save program");
    } finally {
      setSaving(false);
    }
  }

  function openEdit(q: any) {
    setForm({
      id: q.id,
      title: q.title || "",
      subjectCode: q.subjectCode || "ML",
      difficulty: q.difficulty || "MEDIUM",
      maxMarks: String(q.maxMarks ?? q.marks ?? 10),
      description: q.description || "",
      inputFormat: q.inputFormat || "",
      outputFormat: q.outputFormat || "",
      constraints: q.constraints || "",
      supportedLanguages:
        Array.isArray(q.supportedLanguages) && q.supportedLanguages.length > 0
          ? q.supportedLanguages
          : [...ALL_LANGUAGES],
      evaluationMethod: q.evaluationMethod || "EXACT",
      evaluationTolerance: String(q.evaluationTolerance ?? 0.01),
      testCases:
        Array.isArray(q.testCases) && q.testCases.length > 0
          ? q.testCases.map((tc: any) => ({
              input: tc.input ?? "",
              expectedOutput: tc.expectedOutput ?? "",
              explanation: tc.explanation ?? "",
              isHidden: Boolean(tc.isHidden),
              marks: String(tc.marks ?? 0),
            }))
          : [],
    });
    setShowCreate(true);
  }

  async function handleTogglePublish(q: any) {
    try {
      await api.patch(`/faculty/question-bank/${q.id}`, { isPublished: !q.isPublished });
      toast.success(q.isPublished ? "Unpublished (moved to draft)" : "Published directly to students");
      loadQuestions();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || "Failed to update status");
    }
  }

  async function handleDuplicate(q: any) {
    try {
      await api.post("/faculty/question-bank", {
        title: `${q.title} (Copy)`,
        subjectCode: q.subjectCode || "ML",
        difficulty: q.difficulty || "MEDIUM",
        maxMarks: q.maxMarks ?? q.marks ?? 10,
        description: q.description || "",
        inputFormat: q.inputFormat || "",
        outputFormat: q.outputFormat || "",
        constraints: q.constraints || "",
        supportedLanguages: q.supportedLanguages || [...ALL_LANGUAGES],
        evaluationMethod: q.evaluationMethod || "EXACT",
        evaluationTolerance: q.evaluationTolerance ?? 0.01,
        testCases: (q.testCases || []).map((tc: any) => ({
          input: tc.input ?? "",
          expectedOutput: tc.expectedOutput ?? "",
          explanation: tc.explanation ?? "",
          isHidden: Boolean(tc.isHidden),
          marks: Number(tc.marks ?? 0),
        })),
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
      subtitle="Create LeetCode-style questions with weighted public & hidden test cases and publish directly to students"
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
        <Button
          onClick={() => {
            setForm(EMPTY_FORM);
            setShowCreate(true);
          }}
        >
          <Plus className="mr-2 h-4 w-4" /> Create Program
        </Button>
      </div>

      {showCreate && (
        <div className="mb-6 rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              {form.id ? "Edit Laboratory Program" : "Create Laboratory Program"}
            </h3>
            <button type="button" onClick={() => setShowCreate(false)}>
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              placeholder="Question Title"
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
              step="0.25"
              min={0.5}
              max={100}
              placeholder="Max Marks"
              value={form.maxMarks}
              onChange={(e) => setForm({ ...form, maxMarks: e.target.value })}
              className="rounded border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          <textarea
            placeholder="Problem Description & Aim (Markdown supported)"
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

          {/* Supported Languages & Evaluation Method */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-border p-3 bg-muted/20">
            <div>
              <div className="text-xs font-semibold mb-1.5">Supported Languages</div>
              <div className="flex flex-wrap gap-2">
                {ALL_LANGUAGES.map((lang) => (
                  <label key={lang} className="inline-flex items-center gap-1 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.supportedLanguages.includes(lang)}
                      onChange={() => toggleLang(lang)}
                    />
                    {lang}
                  </label>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="text-xs font-semibold mb-1">Evaluation Method</div>
                <select
                  value={form.evaluationMethod}
                  onChange={(e) => setForm({ ...form, evaluationMethod: e.target.value })}
                  className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
                >
                  <option value="EXACT">Strict Exact Output Match</option>
                  <option value="PROMPT_AWARE">Educational Prompt-Aware (Python input prompts)</option>
                  <option value="WHITESPACE_NORMALIZED">Whitespace-Normalized Match</option>
                  <option value="NUMERIC_TOLERANCE">Numeric / Array Tolerance</option>
                  <option value="ML_METRIC">ML Model Metric Tolerance</option>
                  <option value="UNORDERED">Unordered Output Comparison</option>
                  <option value="STRUCTURED">Structured JSON Comparison</option>
                </select>
              </div>
              <div>
                <div className="text-xs font-semibold mb-1">Tolerance (±)</div>
                <input
                  type="number"
                  step="0.001"
                  min={0}
                  value={form.evaluationTolerance}
                  onChange={(e) => setForm({ ...form, evaluationTolerance: e.target.value })}
                  disabled={!["NUMERIC_TOLERANCE", "ML_METRIC"].includes(form.evaluationMethod)}
                  className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Marks Distribution Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-lg border border-border p-3 text-xs bg-muted/30">
            <div>
              <span className="text-muted-foreground">Public Marks:</span>{" "}
              <strong>{publicMarks.toFixed(2)}</strong>
            </div>
            <div>
              <span className="text-muted-foreground">Hidden Marks:</span>{" "}
              <strong>{hiddenMarks.toFixed(2)}</strong>
            </div>
            <div>
              <span className="text-muted-foreground">Allocated:</span>{" "}
              <strong>{totalAllocated.toFixed(2)}</strong>
            </div>
            <div>
              <span className="text-muted-foreground">Max Marks:</span>{" "}
              <strong>{maxMarksNum.toFixed(2)}</strong>
            </div>
            <div>
              <span className="text-muted-foreground">Remaining:</span>{" "}
              <strong
                className={
                  Math.abs(remainingMarks) <= 0.01 ? "text-emerald-600" : "text-destructive"
                }
              >
                {remainingMarks.toFixed(2)}
              </strong>
            </div>
          </div>

          {/* Public & Hidden Test Cases */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold">
                Test Cases ({form.testCases.filter((t) => !t.isHidden).length} Public,{" "}
                {form.testCases.filter((t) => t.isHidden).length} Hidden)
              </span>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => addTestCase(false)}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> Add Public Test Case
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => addTestCase(true)}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> Add Hidden Test Case
                </Button>
              </div>
            </div>

            {form.testCases.map((tc, idx) => (
              <div
                key={idx}
                className="space-y-2 rounded border border-border p-2.5 bg-background"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
                  <div className="sm:col-span-2 space-y-1.5 pt-1">
                    <Badge variant={tc.isHidden ? "secondary" : "default"}>
                      {tc.isHidden ? "Hidden" : "Public"} #{idx + 1}
                    </Badge>
                    <select
                      aria-label="Test case visibility"
                      value={tc.isHidden ? "hidden" : "public"}
                      onChange={(e) => updateTestCase(idx, { isHidden: e.target.value === "hidden" })}
                      className="w-full rounded border border-input bg-background px-1.5 py-1 text-[11px]"
                    >
                      <option value="public">Public Sample</option>
                      <option value="hidden">Hidden Eval</option>
                    </select>
                  </div>
                  <textarea
                    placeholder="Sample / Test Input (multiline supported; empty for no stdin)"
                    rows={2}
                    value={tc.input}
                    onChange={(e) => updateTestCase(idx, { input: e.target.value })}
                    className="sm:col-span-4 rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
                  />
                  <textarea
                    placeholder="Expected Output *"
                    rows={2}
                    value={tc.expectedOutput}
                    onChange={(e) => updateTestCase(idx, { expectedOutput: e.target.value })}
                    className="sm:col-span-4 rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
                  />
                  <div className="sm:col-span-2 flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.25"
                      min={0}
                      placeholder="Marks"
                      value={tc.marks}
                      onChange={(e) => updateTestCase(idx, { marks: e.target.value })}
                      className="w-20 rounded border border-input bg-background px-2 py-1.5 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => removeTestCase(idx)}
                      aria-label="Remove test case"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                {!tc.isHidden && (
                  <input
                    type="text"
                    placeholder="Sample Explanation (optional — visible to students)"
                    value={tc.explanation || ""}
                    onChange={(e) => updateTestCase(idx, { explanation: e.target.value })}
                    className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
            <span className="text-xs text-muted-foreground">
              {!marksValidForPublish
                ? "Ensure allocated test case marks equal Maximum Marks and every test case has an expected output to publish."
                : "Marks distribution valid — ready to publish directly."}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setPreviewData({
                    ...form,
                    marks: maxMarksNum,
                    testCases: form.testCases.filter((t) => !t.isHidden),
                  });
                  setPreviewOpen(true);
                }}
              >
                <Eye className="mr-1.5 h-3.5 w-3.5" /> Preview Question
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
                disabled={saving || !marksValidForPublish}
                onClick={() => void submitProgram(true)}
              >
                <Send className="mr-1.5 h-3.5 w-3.5" />
                {saving ? "Publishing..." : "Publish Now"}
              </Button>
            </div>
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
                <TableHead>Test Cases</TableHead>
                <TableHead>Max Marks</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((q) => {
                const pubCount = (q.testCases || []).filter((t: any) => !t.isHidden).length;
                const hidCount = (q.testCases || []).filter((t: any) => t.isHidden).length;
                return (
                  <TableRow key={q.id}>
                    <TableCell className="font-medium">{q.title}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{q.subjectCode || "—"}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{q.difficulty || "MEDIUM"}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {pubCount} Public / {hidCount} Hidden
                    </TableCell>
                    <TableCell className="text-xs font-semibold">{q.maxMarks ?? q.marks ?? 10}</TableCell>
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
                        <Button size="sm" variant="outline" onClick={() => openEdit(q)}>
                          <Edit className="h-3.5 w-3.5" />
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
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {/* LeetCode-style Preview Dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 flex-wrap">
              <span>{previewData?.title || "Untitled Program"}</span>
              <Badge variant="secondary">{previewData?.difficulty || "MEDIUM"}</Badge>
              <Badge variant="outline">{previewData?.subjectCode || "ML"}</Badge>
              <Badge variant="outline">{previewData?.maxMarks ?? previewData?.marks ?? 10} Marks</Badge>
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
            {(previewData?.testCases || []).filter((t: any) => !t.isHidden).length > 0 && (
              <div>
                <h4 className="font-semibold text-xs uppercase text-muted-foreground mb-1">
                  Public Examples (Student View)
                </h4>
                <div className="space-y-2">
                  {(previewData?.testCases || [])
                    .filter((t: any) => !t.isHidden)
                    .map((tc: any, idx: number) => (
                      <div key={idx} className="rounded border p-2.5 text-xs font-mono space-y-1">
                        <div className="font-sans font-semibold text-muted-foreground">
                          Example {idx + 1} ({tc.marks} marks)
                        </div>
                        <div>Input: {tc.input || "(empty)"}</div>
                        <div>Expected Output: {tc.expectedOutput}</div>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}

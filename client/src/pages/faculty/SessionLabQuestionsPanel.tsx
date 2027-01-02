"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { api } from "@/services/api";
import { toast } from "sonner";

interface Props {
  isHod: boolean;
}

export function SessionLabQuestionsPanel({ isHod }: Props) {
  const [loading, setLoading] = useState(true);
  const [sessions, setSessions] = useState<any[]>([]);
  const [reusable, setReusable] = useState<any[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [sessionMeta, setSessionMeta] = useState<any>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [qLoading, setQLoading] = useState(false);

  // Add existing / new question form
  const [addMode, setAddMode] = useState<"NEW" | "EXISTING">("NEW");
  const [existingQuestionId, setExistingQuestionId] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newMarks, setNewMarks] = useState(20);
  const [newDifficulty, setNewDifficulty] = useState("MEDIUM");
  const [newSampleIn, setNewSampleIn] = useState("");
  const [newSampleOut, setNewSampleOut] = useState("");
  const [saving, setSaving] = useState(false);

  // Copy questions modal state
  const [copyTargetId, setCopyTargetId] = useState("");
  const [copying, setCopying] = useState(false);

  // Preview state
  const [previewQ, setPreviewQ] = useState<any | null>(null);

  // HOD monitoring
  const [monitoring, setMonitoring] = useState<any | null>(null);

  const loadContext = async () => {
    setLoading(true);
    try {
      const [ctxRes, monRes] = await Promise.all([
        api.get("/portal/lab-questions/context"),
        isHod ? api.get("/portal/hod/lab-questions/monitoring").catch(() => ({ data: { data: null } })) : Promise.resolve({ data: { data: null } }),
      ]);
      const sess = ctxRes.data?.data?.sessions || [];
      setSessions(sess);
      setReusable(ctxRes.data?.data?.reusableQuestions || []);
      setMonitoring(monRes.data?.data || null);
      if (!selectedSessionId && sess[0]) {
        setSelectedSessionId(sess[0].id);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load lab question sessions");
    } finally {
      setLoading(false);
    }
  };

  const loadSessionQuestions = async (schedId: string) => {
    if (!schedId) {
      setQuestions([]);
      setSessionMeta(null);
      return;
    }
    setQLoading(true);
    try {
      const res = await api.get(`/portal/lab-questions/sessions/${schedId}`);
      setSessionMeta(res.data?.data?.session || null);
      setQuestions(res.data?.data?.questions || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load session questions");
      setQuestions([]);
    } finally {
      setQLoading(false);
    }
  };

  useEffect(() => {
    void loadContext();
  }, [isHod]);

  useEffect(() => {
    if (selectedSessionId) void loadSessionQuestions(selectedSessionId);
  }, [selectedSessionId]);

  const copyTargets = useMemo(
    () => sessions.filter((s) => s.id !== selectedSessionId),
    [sessions, selectedSessionId]
  );

  const handleAdd = async (publishNow: boolean) => {
    if (!selectedSessionId) return;
    setSaving(true);
    try {
      if (addMode === "EXISTING") {
        if (!existingQuestionId) {
          toast.error("Select one of your questions");
          return;
        }
        await api.post(`/portal/lab-questions/sessions/${selectedSessionId}`, {
          questionId: existingQuestionId,
          marks: newMarks,
          isPublished: publishNow,
        });
      } else {
        if (!newTitle.trim() || !newDesc.trim()) {
          toast.error("Question title and problem statement are required");
          return;
        }
        await api.post(`/portal/lab-questions/sessions/${selectedSessionId}`, {
          marks: newMarks,
          isPublished: publishNow,
          newQuestion: {
            title: newTitle.trim(),
            description: newDesc.trim(),
            difficulty: newDifficulty,
            marks: newMarks,
            testCases:
              newSampleIn.trim() || newSampleOut.trim()
                ? [{ input: newSampleIn, expectedOutput: newSampleOut, isHidden: false, isSample: true, marks: newMarks }]
                : [],
          },
        });
        setNewTitle("");
        setNewDesc("");
        setNewSampleIn("");
        setNewSampleOut("");
      }
      toast.success(publishNow ? "Question published for this session" : "Question saved as draft");
      await loadSessionQuestions(selectedSessionId);
      await loadContext();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to save question");
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async (lq: any) => {
    try {
      await api.patch(`/portal/lab-questions/${lq.id}`, { isPublished: !lq.isPublished });
      toast.success(!lq.isPublished ? "Published to assigned students" : "Moved back to draft");
      await loadSessionQuestions(selectedSessionId);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Update failed");
    }
  };

  const handleDelete = async (lq: any) => {
    try {
      await api.delete(`/portal/lab-questions/${lq.id}`);
      toast.success("Unpublished question removed");
      await loadSessionQuestions(selectedSessionId);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Delete failed");
    }
  };

  const handleMove = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= questions.length) return;
    const copy = [...questions];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    try {
      await api.post(`/portal/lab-questions/sessions/${selectedSessionId}/reorder`, {
        orderedIds: copy.map((q) => q.id),
      });
      await loadSessionQuestions(selectedSessionId);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Reorder failed");
    }
  };

  const handleCopy = async () => {
    if (!selectedSessionId || !copyTargetId) return;
    setCopying(true);
    try {
      const res = await api.post(`/portal/lab-questions/sessions/${selectedSessionId}/copy`, {
        targetScheduleId: copyTargetId,
      });
      toast.success(`Copied ${res.data?.data?.copiedCount || 0} question(s) as independent draft`);
      setCopyTargetId("");
      await loadContext();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Copy failed");
    } finally {
      setCopying(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-xs text-muted-foreground gap-2">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading assigned laboratory sessions…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Faculty-Specific Week-Wise Laboratory Questions
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Every faculty member manages independent questions per assigned section, week, and session. Students never see another faculty&apos;s questions or drafts.
          </p>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          {sessions.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground">
              No assigned laboratory sessions found. Schedule a laboratory session first.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                <div className="md:col-span-2">
                  <label className="block font-semibold mb-1">
                    Select Assigned Lab / Section / Week / Session
                  </label>
                  <select
                    value={selectedSessionId}
                    onChange={(e) => setSelectedSessionId(e.target.value)}
                    className="w-full rounded-md border bg-background px-2.5 py-2"
                  >
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        [{s.subjectCode} • Sec {s.sectionCode} ({s.groupName})] {s.weekNumber ? `Week ${s.weekNumber} — ` : ""}{s.title} ({s.facultyName}) [{s.questionCount} Q]
                      </option>
                    ))}
                  </select>
                </div>

                {copyTargets.length > 0 && questions.length > 0 && (
                  <div className="flex gap-1.5 items-end">
                    <div className="flex-1 min-w-0">
                      <label className="block font-semibold mb-1">Copy to own session</label>
                      <select
                        value={copyTargetId}
                        onChange={(e) => setCopyTargetId(e.target.value)}
                        className="w-full rounded-md border bg-background px-2 py-2"
                      >
                        <option value="">Target session…</option>
                        {copyTargets.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.subjectCode} {t.sectionCode} {t.weekNumber ? `W${t.weekNumber}` : ""} — {t.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button size="sm" variant="outline" disabled={!copyTargetId || copying} onClick={() => void handleCopy()} className="h-[34px]">
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </div>

              {/* Add Question Box */}
              <div className="rounded-lg border bg-muted/20 p-3 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-semibold text-[#2D493B] dark:text-[#F3EADB]">
                    Add Question to Selected Session
                  </span>
                  <div className="inline-flex rounded border bg-background p-0.5">
                    <button type="button" onClick={() => setAddMode("NEW")} className={`px-2 py-0.5 rounded ${addMode === "NEW" ? "bg-[#2D493B] text-white" : ""}`}>
                      Create New
                    </button>
                    <button type="button" onClick={() => setAddMode("EXISTING")} className={`px-2 py-0.5 rounded ${addMode === "EXISTING" ? "bg-[#2D493B] text-white" : ""}`}>
                      Reuse My Question
                    </button>
                  </div>
                </div>

                {addMode === "EXISTING" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select value={existingQuestionId} onChange={(e) => setExistingQuestionId(e.target.value)} className="sm:col-span-2 rounded border bg-background px-2 py-1.5">
                      <option value="">Select one of your created questions…</option>
                      {reusable.map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.title} ({q.difficulty}, {q.testCaseCount} TC)
                        </option>
                      ))}
                    </select>
                    <input type="number" min={1} max={100} value={newMarks} onChange={(e) => setNewMarks(Number(e.target.value))} placeholder="Marks" className="rounded border bg-background px-2 py-1.5" />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Experiment / Question Title" className="sm:col-span-2 rounded border bg-background px-2 py-1.5" />
                    <select value={newDifficulty} onChange={(e) => setNewDifficulty(e.target.value)} className="rounded border bg-background px-2 py-1.5">
                      <option value="EASY">Easy</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="HARD">Hard</option>
                    </select>
                    <input type="number" min={1} max={100} value={newMarks} onChange={(e) => setNewMarks(Number(e.target.value))} placeholder="Marks" className="rounded border bg-background px-2 py-1.5" />
                    <textarea value={newDesc} onChange={(e) => setNewDesc(e.target.value)} rows={2} placeholder="Aim & Problem Statement" className="sm:col-span-4 rounded border bg-background px-2 py-1.5" />
                    <textarea value={newSampleIn} onChange={(e) => setNewSampleIn(e.target.value)} rows={2} placeholder="Public Sample Input (optional)" className="sm:col-span-2 rounded border bg-background px-2 py-1.5 font-mono" />
                    <textarea value={newSampleOut} onChange={(e) => setNewSampleOut(e.target.value)} rows={2} placeholder="Expected Public Sample Output (optional)" className="sm:col-span-2 rounded border bg-background px-2 py-1.5 font-mono" />
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" disabled={saving} onClick={() => void handleAdd(false)}>
                    Save Draft
                  </Button>
                  <Button size="sm" disabled={saving} onClick={() => void handleAdd(true)} className="bg-[#2D493B] text-white gap-1">
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                    Publish to Session
                  </Button>
                </div>
              </div>

              {/* Session Questions Table */}
              {qLoading ? (
                <div className="py-6 text-center text-muted-foreground">Loading session questions…</div>
              ) : questions.length === 0 ? (
                <div className="py-8 text-center rounded border border-dashed text-muted-foreground">
                  No questions uploaded for this session yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Order</TableHead>
                        <TableHead>Question Title</TableHead>
                        <TableHead>Marks / TC</TableHead>
                        <TableHead>Completed</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {questions.map((lq, idx) => (
                        <TableRow key={lq.id}>
                          <TableCell className="whitespace-nowrap">
                            <div className="inline-flex items-center gap-0.5">
                              <span className="font-bold mr-1">#{idx + 1}</span>
                              <button type="button" onClick={() => void handleMove(idx, -1)} disabled={idx === 0} className="p-0.5 rounded hover:bg-muted disabled:opacity-30"><ArrowUp className="h-3 w-3" /></button>
                              <button type="button" onClick={() => void handleMove(idx, 1)} disabled={idx === questions.length - 1} className="p-0.5 rounded hover:bg-muted disabled:opacity-30"><ArrowDown className="h-3 w-3" /></button>
                            </div>
                          </TableCell>
                          <TableCell className="font-medium">{lq.title}</TableCell>
                          <TableCell>{lq.marks} marks • {lq.testCaseCount} TC</TableCell>
                          <TableCell>{lq.completedStudents} / {sessionMeta?.eligibleStudents ?? 0}</TableCell>
                          <TableCell>
                            <Badge variant={lq.isPublished ? "success" : "warning"}>
                              {lq.isPublished ? "PUBLISHED" : "DRAFT"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right space-x-1 whitespace-nowrap">
                            <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setPreviewQ(lq)}>
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                            <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void handleTogglePublish(lq)}>
                              {lq.isPublished ? "Unpublish" : "Publish"}
                            </Button>
                            {!lq.isPublished && (
                              <Button size="sm" variant="destructive" className="h-7 px-2" onClick={() => void handleDelete(lq)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* HOD Monitoring & Legacy Unassigned Questions Alert */}
      {isHod && monitoring && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">HOD Question Upload Monitoring</CardTitle>
            <p className="text-xs text-muted-foreground">
              {monitoring.pendingUploadCount} active session(s) awaiting published faculty questions.
            </p>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {(monitoring.legacyUnassignedQuestions || []).length > 0 && (
              <div className="rounded-md border border-amber-400/50 bg-amber-50/50 dark:bg-amber-950/20 p-3 space-y-1">
                <div className="font-semibold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4" />
                  {monitoring.legacyUnassignedQuestions.length} Legacy Subject-Level Question(s) Flagged for Review
                </div>
                <p className="text-muted-foreground">
                  Retained safely without auto-assigning to any faculty or section: {monitoring.legacyUnassignedQuestions.map((q: any) => `[${q.subjectCode || "GEN"}] ${q.title}`).join(", ")}
                </p>
              </div>
            )}
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Faculty</TableHead>
                    <TableHead>Lab / Section</TableHead>
                    <TableHead>Week / Session</TableHead>
                    <TableHead>Uploaded</TableHead>
                    <TableHead>Published</TableHead>
                    <TableHead>Draft</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(monitoring.rows || []).slice(0, 40).map((r: any) => (
                    <TableRow key={r.scheduleId}>
                      <TableCell className="font-medium">{r.facultyName}</TableCell>
                      <TableCell>{r.subjectCode} • {r.sectionCode} ({r.groupName})</TableCell>
                      <TableCell>{r.weekNumber ? `W${r.weekNumber}: ` : ""}{r.sessionTitle}</TableCell>
                      <TableCell>{r.uploadedQuestions}</TableCell>
                      <TableCell>{r.publishedQuestions}</TableCell>
                      <TableCell>{r.draftQuestions}</TableCell>
                      <TableCell>
                        <Badge variant={r.pendingUpload ? "warning" : "success"}>
                          {r.pendingUpload ? "PENDING UPLOAD" : "PUBLISHED"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {previewQ && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setPreviewQ(null)}>
          <div className="w-full max-w-lg rounded-xl border bg-background p-5 space-y-2 text-xs shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">{previewQ.title}</h3>
              <Button size="sm" variant="ghost" onClick={() => setPreviewQ(null)}>Close</Button>
            </div>
            <p className="text-muted-foreground">{previewQ.difficulty} • {previewQ.marks} marks • {previewQ.testCaseCount} test cases</p>
            <p className="whitespace-pre-wrap pt-2">{previewQ.description}</p>
          </div>
        </div>
      )}
    </div>
  );
}

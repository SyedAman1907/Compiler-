"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { api } from "@/services/api";
import { toast } from "sonner";
import {
  Loader2,
  Plus,
  Edit,
  Send,
  XCircle,
  Eye,
  Download,
  Trophy,
  Users,
  FileCode2,
  CheckCircle2,
} from "lucide-react";

interface ContestFormState {
  id?: string;
  title: string;
  description: string;
  difficulty: string;
  contestStartAt: string;
  contestEndAt: string;
  durationMinutes: string;
  marks: string;
  eligibleSections: string;
}

const EMPTY_FORM: ContestFormState = {
  title: "",
  description: "",
  difficulty: "MEDIUM",
  contestStartAt: "",
  contestEndAt: "",
  durationMinutes: "90",
  marks: "100",
  eligibleSections: "A,B,C,D,E,F",
};

function toLocalInput(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminContests() {
  const [loading, setLoading] = useState(true);
  const [contests, setContests] = useState<any[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<ContestFormState>(EMPTY_FORM);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<any>(null);
  const [detailTab, setDetailTab] = useState<"questions" | "participants" | "submissions" | "leaderboard">("questions");
  const [selectedQuestionId, setSelectedQuestionId] = useState("");
  const [assignSection, setAssignSection] = useState("");
  const [assignGroup, setAssignGroup] = useState("");
  const [assignRegNos, setAssignRegNos] = useState("");

  async function loadContests() {
    setLoading(true);
    try {
      const res = await api.get("/admin/contests");
      const payload = res.data?.data;
      setContests(Array.isArray(payload?.contests) ? payload.contests : []);
    } catch {
      toast.error("Failed to load contests");
      setContests([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadContests();
  }, []);

  async function openDetails(contestId: string) {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailTab("questions");
    try {
      const res = await api.get(`/admin/contests/${contestId}/details`);
      setDetail(res.data?.data || null);
      const firstAvail = res.data?.data?.availableQuestions?.[0]?.id || "";
      setSelectedQuestionId(firstAvail);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load contest details");
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleSaveContest() {
    if (form.title.trim().length < 3) {
      toast.error("Contest title must be at least 3 characters");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        difficulty: form.difficulty,
        contestStartAt: form.contestStartAt ? new Date(form.contestStartAt).toISOString() : null,
        contestEndAt: form.contestEndAt ? new Date(form.contestEndAt).toISOString() : null,
        durationMinutes: form.durationMinutes ? Number(form.durationMinutes) : null,
        marks: form.marks ? Number(form.marks) : 100,
        eligibleSections: form.eligibleSections
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean),
      };
      if (form.id) {
        await api.put(`/admin/contests/${form.id}`, payload);
        toast.success("Contest updated");
      } else {
        await api.post("/admin/contests", payload);
        toast.success("Contest created");
      }
      setFormOpen(false);
      await loadContests();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || "Failed to save contest");
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish(contestId: string) {
    try {
      await api.post(`/admin/contests/${contestId}/publish`);
      toast.success("Contest published");
      await loadContests();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to publish contest");
    }
  }

  async function handleCancel(contestId: string) {
    try {
      await api.post(`/admin/contests/${contestId}/cancel`);
      toast.success("Contest cancelled");
      await loadContests();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to cancel contest");
    }
  }

  async function handleAddQuestion() {
    if (!detail?.contest?.id || !selectedQuestionId) return;
    try {
      await api.post(`/admin/contests/${detail.contest.id}/questions`, {
        questionId: selectedQuestionId,
      });
      toast.success("Question added to contest");
      await openDetails(detail.contest.id);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to add question");
    }
  }

  async function handleAssignStudents() {
    if (!detail?.contest?.id) return;
    const regNos = assignRegNos
      .split(/[\s,]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (!assignSection && !assignGroup && regNos.length === 0) {
      toast.error("Specify a section, lab group, or registration numbers");
      return;
    }
    try {
      const res = await api.post(`/admin/contests/${detail.contest.id}/assign-students`, {
        section: assignSection || undefined,
        labGroup: assignGroup || undefined,
        registrationNumbers: regNos.length > 0 ? regNos : undefined,
      });
      toast.success(`Assigned ${res.data?.data?.assignedCount || 0} eligible student(s)`);
      setAssignRegNos("");
      await openDetails(detail.contest.id);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || "Failed to assign students");
    }
  }

  function handleExportResults() {
    if (!detail?.leaderboard) return;
    const rows = [
      ["Rank", "Registration No", "Name", "Section", "Score", "Problems Solved"].join(","),
      ...detail.leaderboard.map((r: any) =>
        [r.rank, r.registrationNumber, `"${r.fullName}"`, r.section || "", r.score, r.problemsSolved].join(",")
      ),
    ];
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${detail.contest.slug || "contest"}-results.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <PageShell
      title="Contest Management"
      subtitle="Create, schedule, publish, assign students, and export institutional coding contest results"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="text-sm text-muted-foreground">
          Total contests: <strong className="text-foreground">{contests.length}</strong>
        </div>
        <Button
          onClick={() => {
            setForm(EMPTY_FORM);
            setFormOpen(true);
          }}
        >
          <Plus className="mr-2 h-4 w-4" /> Create Contest
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : contests.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center text-sm text-muted-foreground">
            No contests found. Click <strong>Create Contest</strong> to schedule one.
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Contest Title</TableHead>
                <TableHead>Difficulty</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Start Time</TableHead>
                <TableHead>End Time</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {contests.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">
                    <div>{c.title}</div>
                    {c.organizerName && (
                      <div className="text-xs text-muted-foreground">{c.organizerName}</div>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{c.difficulty || "MEDIUM"}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        c.status === "LIVE"
                          ? "success"
                          : c.status === "UPCOMING"
                          ? "secondary"
                          : c.status === "CANCELLED"
                          ? "destructive"
                          : "outline"
                      }
                    >
                      {c.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {c.contestStartAt ? new Date(c.contestStartAt).toLocaleString() : c.startTime || "Not scheduled"}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {c.contestEndAt ? new Date(c.contestEndAt).toLocaleString() : "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1 flex-wrap">
                      <Button size="sm" variant="outline" onClick={() => void openDetails(c.id)}>
                        <Eye className="h-3.5 w-3.5 mr-1" /> Manage
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setForm({
                            id: c.id,
                            title: c.title || "",
                            description: c.description || "",
                            difficulty: c.difficulty || "MEDIUM",
                            contestStartAt: toLocalInput(c.contestStartAt),
                            contestEndAt: toLocalInput(c.contestEndAt),
                            durationMinutes: String(c.durationMinutes || "90"),
                            marks: String(c.marks || "100"),
                            eligibleSections: Array.isArray(c.eligibleSections)
                              ? c.eligibleSections.join(",")
                              : "",
                          });
                          setFormOpen(true);
                        }}
                      >
                        <Edit className="h-3.5 w-3.5 mr-1" /> Edit
                      </Button>
                      {c.status === "DRAFT" && (
                        <Button size="sm" onClick={() => void handlePublish(c.id)}>
                          <Send className="h-3.5 w-3.5 mr-1" /> Publish
                        </Button>
                      )}
                      {c.status !== "CANCELLED" && c.status !== "ENDED" && (
                        <Button size="sm" variant="destructive" onClick={() => void handleCancel(c.id)}>
                          <XCircle className="h-3.5 w-3.5 mr-1" /> Cancel
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Create / Edit Contest Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{form.id ? "Edit Contest" : "Create Contest"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label>Title</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="e.g. III-II Coding Assessment 1"
              />
            </div>
            <div>
              <Label>Description</Label>
              <Input
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Rules and overview"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Difficulty</Label>
                <select
                  value={form.difficulty}
                  onChange={(e) => setForm((f) => ({ ...f, difficulty: e.target.value }))}
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                >
                  <option value="EASY">Easy</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HARD">Hard</option>
                </select>
              </div>
              <div>
                <Label>Total Marks</Label>
                <Input
                  type="number"
                  value={form.marks}
                  onChange={(e) => setForm((f) => ({ ...f, marks: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Start Time</Label>
                <Input
                  type="datetime-local"
                  value={form.contestStartAt}
                  onChange={(e) => setForm((f) => ({ ...f, contestStartAt: e.target.value }))}
                />
              </div>
              <div>
                <Label>End Time</Label>
                <Input
                  type="datetime-local"
                  value={form.contestEndAt}
                  onChange={(e) => setForm((f) => ({ ...f, contestEndAt: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Duration (minutes)</Label>
                <Input
                  type="number"
                  value={form.durationMinutes}
                  onChange={(e) => setForm((f) => ({ ...f, durationMinutes: e.target.value }))}
                />
              </div>
              <div>
                <Label>Eligible Sections (comma separated)</Label>
                <Input
                  value={form.eligibleSections}
                  onChange={(e) => setForm((f) => ({ ...f, eligibleSections: e.target.value }))}
                  placeholder="A,B,C"
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleSaveContest()} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save Contest
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Contest Management Detail Dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between pr-6">
              <span>{detail?.contest?.title || "Contest Details"}</span>
              {detail?.leaderboard && (
                <Button size="sm" variant="outline" onClick={handleExportResults}>
                  <Download className="h-3.5 w-3.5 mr-1" /> Export Results CSV
                </Button>
              )}
            </DialogTitle>
          </DialogHeader>

          {detailLoading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : detail ? (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2 border-b pb-2">
                <Button
                  size="sm"
                  variant={detailTab === "questions" ? "default" : "outline"}
                  onClick={() => setDetailTab("questions")}
                >
                  <FileCode2 className="h-3.5 w-3.5 mr-1" /> Questions ({detail.questions?.length || 0})
                </Button>
                <Button
                  size="sm"
                  variant={detailTab === "participants" ? "default" : "outline"}
                  onClick={() => setDetailTab("participants")}
                >
                  <Users className="h-3.5 w-3.5 mr-1" /> Participants ({detail.participants?.length || 0})
                </Button>
                <Button
                  size="sm"
                  variant={detailTab === "submissions" ? "default" : "outline"}
                  onClick={() => setDetailTab("submissions")}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Submissions ({detail.submissions?.length || 0})
                </Button>
                <Button
                  size="sm"
                  variant={detailTab === "leaderboard" ? "default" : "outline"}
                  onClick={() => setDetailTab("leaderboard")}
                >
                  <Trophy className="h-3.5 w-3.5 mr-1" /> Leaderboard
                </Button>
              </div>

              {detailTab === "questions" && (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    <select
                      value={selectedQuestionId}
                      onChange={(e) => setSelectedQuestionId(e.target.value)}
                      className="flex-1 rounded-md border bg-background px-3 py-2 text-sm"
                    >
                      {(detail.availableQuestions || []).map((q: any) => (
                        <option key={q.id} value={q.id}>
                          {q.title} ({q.difficulty}, {q.marks} marks)
                        </option>
                      ))}
                    </select>
                    <Button onClick={() => void handleAddQuestion()}>Add Question</Button>
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>#</TableHead>
                        <TableHead>Title</TableHead>
                        <TableHead>Difficulty</TableHead>
                        <TableHead>Marks</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(detail.questions || []).map((cq: any, idx: number) => (
                        <TableRow key={cq.id}>
                          <TableCell>{idx + 1}</TableCell>
                          <TableCell>{cq.question?.title}</TableCell>
                          <TableCell>{cq.question?.difficulty}</TableCell>
                          <TableCell>{cq.marks}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              {detailTab === "participants" && (
                <div className="space-y-3">
                  <Card>
                    <CardHeader className="py-3">
                      <CardTitle className="text-sm">Assign Eligible Students</CardTitle>
                    </CardHeader>
                    <CardContent className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <Input
                        placeholder="Section (e.g. A)"
                        value={assignSection}
                        onChange={(e) => setAssignSection(e.target.value)}
                      />
                      <Input
                        placeholder="Group (A or B)"
                        value={assignGroup}
                        onChange={(e) => setAssignGroup(e.target.value)}
                      />
                      <Input
                        placeholder="Reg Nos (comma separated)"
                        value={assignRegNos}
                        onChange={(e) => setAssignRegNos(e.target.value)}
                      />
                      <Button onClick={() => void handleAssignStudents()}>Assign Students</Button>
                    </CardContent>
                  </Card>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Reg No</TableHead>
                        <TableHead>Student</TableHead>
                        <TableHead>Section</TableHead>
                        <TableHead>Group</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(detail.participants || []).map((p: any) => (
                        <TableRow key={p.id}>
                          <TableCell className="font-mono text-xs">{p.student?.registrationNumber}</TableCell>
                          <TableCell>{p.student?.fullName}</TableCell>
                          <TableCell>{p.student?.section}</TableCell>
                          <TableCell>{p.student?.labGroup}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              {detailTab === "submissions" && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Language</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Score</TableHead>
                      <TableHead>Submitted At</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(detail.submissions || []).map((s: any) => (
                      <TableRow key={s.id}>
                        <TableCell>
                          {s.user?.registrationNumber} — {s.user?.fullName}
                        </TableCell>
                        <TableCell>{s.language}</TableCell>
                        <TableCell>{s.status}</TableCell>
                        <TableCell>{s.score}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {new Date(s.createdAt).toLocaleString()}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}

              {detailTab === "leaderboard" && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Rank</TableHead>
                      <TableHead>Reg No</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Section</TableHead>
                      <TableHead>Solved</TableHead>
                      <TableHead>Score</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(detail.leaderboard || []).map((row: any) => (
                      <TableRow key={row.registrationNumber}>
                        <TableCell>{row.rank}</TableCell>
                        <TableCell className="font-mono text-xs">{row.registrationNumber}</TableCell>
                        <TableCell>{row.fullName}</TableCell>
                        <TableCell>{row.section}</TableCell>
                        <TableCell>{row.problemsSolved}</TableCell>
                        <TableCell className="font-semibold">{row.score}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}

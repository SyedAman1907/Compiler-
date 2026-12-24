"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Loader2, ShieldAlert, Search, Eye, Trash2, History, CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const settingsSchema = z.object({
  institutionName: z.string().min(1, "Institution name is required"),
  departmentName: z.string().min(1, "Department name is required"),
  academicYear: z.string().min(1, "Academic year is required"),
  smtpHost: z.string().optional(),
  smtpPort: z.string().optional(),
});

export function AdminSettings() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Demo Data Management state
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<any | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewResult, setPreviewResult] = useState<any | null>(null);
  const [historyData, setHistoryData] = useState<any | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [typedConfirmation, setTypedConfirmation] = useState("");
  const [clearing, setClearing] = useState(false);
  const [academicClearOpen, setAcademicClearOpen] = useState(false);
  const [academicClearPassword, setAcademicClearPassword] = useState("");
  const [academicClearConfirm, setAcademicClearConfirm] = useState("");
  const [clearingAcademic, setClearingAcademic] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [fromYear, setFromYear] = useState(2);
  const [fromSem, setFromSem] = useState(2);
  const [toYear, setToYear] = useState(3);
  const [toSem, setToSem] = useState(1);
  const [promoting, setPromoting] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([
    "testAccounts",
    "seededProblems",
    "demoContests",
    "demoForumTopics",
  ]);

  const form = useForm<z.infer<typeof settingsSchema>>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      institutionName: "",
      departmentName: "",
      academicYear: "",
      smtpHost: "",
      smtpPort: "",
    },
  });

  useEffect(() => {
    api.get("/admin/settings")
      .then((res) => {
        const data = res.data.data || {};
        form.setValue("institutionName", data.institutionName || "");
        form.setValue("departmentName", data.departmentName || "");
        form.setValue("academicYear", data.academicYear || "");
        form.setValue("smtpHost", data.smtpHost || "");
        form.setValue("smtpPort", data.smtpPort || "");
      })
      .catch(() => {})
      .finally(() => setLoading(false));
    loadHistory();
  }, []);

  async function loadHistory() {
    try {
      const res = await api.get("/admin/demo-data/history");
      setHistoryData(res.data?.data || null);
    } catch {
      // non-fatal
    }
  }

  async function handleScanDemo() {
    setScanning(true);
    setPreviewResult(null);
    try {
      const res = await api.get("/admin/demo-data/scan");
      setScanResult(res.data?.data || null);
      toast.success("Demo data scan completed");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to scan demo data");
    } finally {
      setScanning(false);
    }
  }

  async function handlePreviewCleanup() {
    setPreviewing(true);
    try {
      const res = await api.post("/admin/demo-data/preview", { categories: selectedCategories });
      setPreviewResult(res.data?.data || null);
      toast.success("Dry-run cleanup preview generated");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to preview cleanup");
    } finally {
      setPreviewing(false);
    }
  }

  async function handleExecuteCleanup() {
    setClearing(true);
    try {
      const res = await api.post("/admin/demo-data/clear", {
        password: adminPassword,
        confirmation: typedConfirmation,
        categories: selectedCategories,
      });
      toast.success("Verified demo data cleaned safely");
      setClearModalOpen(false);
      setAdminPassword("");
      setTypedConfirmation("");
      setPreviewResult(null);
      await Promise.all([handleScanDemo(), loadHistory()]);
      return res.data?.data;
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Demo cleanup failed");
    } finally {
      setClearing(false);
    }
  }

  async function handleDownloadBackup() {
    setBackingUp(true);
    try {
      const res = await api.get("/admin/academic/backup", { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `RGMCSE_ACADEMIC_BACKUP_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Academic database backup downloaded and verified");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to generate academic backup");
    } finally {
      setBackingUp(false);
    }
  }

  async function handleClearAcademicData() {
    setClearingAcademic(true);
    try {
      const res = await api.post("/admin/academic/clear", {
        password: academicClearPassword,
        confirmation: academicClearConfirm,
      });
      toast.success(`Academic records cleared (${res.data?.data?.deletedStudentMaster ?? 0} students)`);
      setAcademicClearOpen(false);
      setAcademicClearPassword("");
      setAcademicClearConfirm("");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to clear academic data");
    } finally {
      setClearingAcademic(false);
    }
  }

  async function handlePromoteStudents() {
    setPromoting(true);
    try {
      const res = await api.post("/admin/students/promote", {
        fromYear,
        fromSemester: fromSem,
        toYear,
        toSemester: toSem,
      });
      toast.success(`Promoted ${res.data?.data?.masterUpdated ?? 0} students to Year ${toYear} Sem ${toSem}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to promote students");
    } finally {
      setPromoting(false);
    }
  }

  async function onSubmit(values: z.infer<typeof settingsSchema>) {
    setSaving(true);
    try {
      await api.post("/admin/settings", values);
    } catch (err: any) {
      console.error("Failed to save settings", err);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <PageShell title="Settings" subtitle="Institutional configuration and preferences">
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell title="System Settings" subtitle="Institutional configuration & Demo Data Management">
      <div className="space-y-8">
        <Card className="max-w-xl">
          <CardHeader>
            <CardTitle className="text-base">Institutional Configuration</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="institutionName">Institution Name</Label>
                <Input id="institutionName" {...form.register("institutionName")} placeholder="RGMCET — Rajeev Gandhi Memorial College of Engineering & Technology" />
                {form.formState.errors.institutionName && (
                  <p className="text-xs text-destructive">{form.formState.errors.institutionName.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="departmentName">Department Name</Label>
                <Input id="departmentName" {...form.register("departmentName")} placeholder="Computer Science & Engineering" />
                {form.formState.errors.departmentName && (
                  <p className="text-xs text-destructive">{form.formState.errors.departmentName.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="academicYear">Academic Year</Label>
                <Input id="academicYear" {...form.register("academicYear")} placeholder="2025-26" />
                {form.formState.errors.academicYear && (
                  <p className="text-xs text-destructive">{form.formState.errors.academicYear.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="smtpHost">SMTP Host</Label>
                <Input id="smtpHost" {...form.register("smtpHost")} placeholder="smtp.college.edu" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="smtpPort">SMTP Port</Label>
                <Input id="smtpPort" {...form.register("smtpPort")} type="number" placeholder="587" />
              </div>
              <Button type="submit" className="w-full" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save Settings
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-600" />
                Demo Data Management
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">
                Scan, preview, and safely archive/soft-delete verified test or seeded records while protecting official academic history.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void handleScanDemo()} disabled={scanning}>
                {scanning ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Search className="h-3.5 w-3.5 mr-1.5" />}
                Scan Demo Data
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void handlePreviewCleanup()} disabled={previewing || !scanResult}>
                {previewing ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Eye className="h-3.5 w-3.5 mr-1.5" />}
                Preview Cleanup
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={!scanResult || scanResult.safeToCleanCount === 0}
                onClick={() => setClearModalOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                Clear Verified Demo Data
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {scanResult && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {[
                    { label: "Protected Students", value: scanResult.protectedAcademicCounts?.officialStudents ?? 0 },
                    { label: "Active Allocations", value: scanResult.protectedAcademicCounts?.activeLabAllocations ?? 0 },
                    { label: "Official Lab Programs", value: scanResult.protectedAcademicCounts?.officialLabPrograms ?? 0 },
                    { label: "Identified Demo Items", value: scanResult.totalIdentified ?? 0 },
                    { label: "Manual Review Required", value: scanResult.manualReviewCount ?? 0 },
                  ].map((s) => (
                    <div key={s.label} className="rounded-lg border p-3 bg-muted/20">
                      <div className="text-[11px] text-muted-foreground">{s.label}</div>
                      <div className="text-lg font-bold">{s.value}</div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-3 text-xs">
                  {[
                    { id: "testAccounts", label: "Test Accounts" },
                    { id: "placeholderFaculty", label: "Placeholder Faculty" },
                    { id: "seededProblems", label: "Seeded Practice Problems" },
                    { id: "demoContests", label: "Demo Contests" },
                    { id: "demoForumTopics", label: "Demo Forum Topics" },
                  ].map((cat) => (
                    <label key={cat.id} className="flex items-center gap-1.5 rounded-md border px-2.5 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedCategories.includes(cat.id)}
                        onChange={(e) => {
                          setSelectedCategories((prev) =>
                            e.target.checked ? [...prev, cat.id] : prev.filter((x) => x !== cat.id)
                          );
                        }}
                      />
                      <span>{cat.label} ({scanResult.byCategory?.[cat.id] ?? 0})</span>
                    </label>
                  ))}
                </div>

                {scanResult.items?.length > 0 ? (
                  <div className="rounded-lg border overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40 border-b">
                        <tr>
                          <th className="text-left p-2.5">Category</th>
                          <th className="text-left p-2.5">Record</th>
                          <th className="text-left p-2.5">Classification</th>
                          <th className="text-left p-2.5">Dependencies / Protection</th>
                        </tr>
                      </thead>
                      <tbody>
                        {scanResult.items.map((item: any) => (
                          <tr key={`${item.category}-${item.id}`} className="border-b last:border-0">
                            <td className="p-2.5 font-mono">{item.category}</td>
                            <td className="p-2.5">
                              <div className="font-medium">{item.label}</div>
                              <div className="text-muted-foreground">{item.identifier}</div>
                            </td>
                            <td className="p-2.5">
                              <span
                                className={`inline-block rounded px-2 py-0.5 font-medium ${
                                  item.classification === "VERIFIED_DEMO"
                                    ? "bg-rose-100 text-rose-700"
                                    : item.classification === "ARCHIVE_ONLY"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                {item.classification}
                              </span>
                            </td>
                            <td className="p-2.5 text-muted-foreground">
                              {item.protectedReason || `${item.dependenciesCount} linked records`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                    <CheckCircle2 className="h-4 w-4" /> No verified demo or seeded records detected.
                  </div>
                )}
              </>
            )}

            {previewResult && (
              <div className="rounded-lg border border-amber-300 bg-amber-50/50 p-3 text-xs space-y-1">
                <div className="font-semibold">Dry-Run Cleanup Preview (No changes made)</div>
                <div>Will Soft-Delete: <strong>{previewResult.willClean?.length ?? 0}</strong></div>
                <div>Will Archive (preserve submissions): <strong>{previewResult.willArchive?.length ?? 0}</strong></div>
                <div>Blocked for Manual Review: <strong>{previewResult.blockedForManualReview?.length ?? 0}</strong></div>
              </div>
            )}

            {historyData && (
              <div className="rounded-lg border p-3 space-y-2">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  <History className="h-3.5 w-3.5" /> Cleanup History &amp; Backup Status
                </div>
                <p className="text-[11px] text-muted-foreground">{historyData.backupPolicy?.note}</p>
                {Array.isArray(historyData.history) && historyData.history.length > 0 ? (
                  <div className="space-y-1 text-xs">
                    {historyData.history.slice(0, 5).map((h: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between border-t pt-1">
                        <span>{h.executedBy} — {new Date(h.executedAt).toLocaleString()}</span>
                        <span className="text-muted-foreground">
                          Cleaned: {(h.summary?.cleanedTestAccounts || 0) + (h.summary?.cleanedProblems || 0) + (h.summary?.cleanedContests || 0) + (h.summary?.cleanedForumTopics || 0)} | Archived: {h.summary?.archivedProblems || 0}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-muted-foreground">No cleanup operations executed yet.</div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={clearModalOpen} onOpenChange={setClearModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Verified Demo Data Cleanup</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              This performs a transactional soft-delete/archive of verified demo items only. Official students, allocations, and historical submissions are protected.
            </p>
            <div className="space-y-1">
              <Label>Administrator Password</Label>
              <Input
                type="password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Re-enter admin password"
              />
            </div>
            <div className="space-y-1">
              <Label>Type CLEAR VERIFIED DEMO DATA to confirm</Label>
              <Input
                value={typedConfirmation}
                onChange={(e) => setTypedConfirmation(e.target.value)}
                placeholder="CLEAR VERIFIED DEMO DATA"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClearModalOpen(false)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={clearing || !adminPassword || typedConfirmation !== "CLEAR VERIFIED DEMO DATA"}
              onClick={() => void handleExecuteCleanup()}
            >
              {clearing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Execute Cleanup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold">Student Promotion Wizard</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              Promote active students from one B.Tech year/semester to the next while preserving historical academic records.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <Label className="text-[11px]">From Year</Label>
                <Input type="number" min={1} max={4} value={fromYear} onChange={(e) => setFromYear(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">From Sem</Label>
                <Input type="number" min={1} max={2} value={fromSem} onChange={(e) => setFromSem(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">To Year</Label>
                <Input type="number" min={1} max={4} value={toYear} onChange={(e) => setToYear(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">To Sem</Label>
                <Input type="number" min={1} max={2} value={toSem} onChange={(e) => setToSem(Number(e.target.value))} />
              </div>
            </div>
            <Button size="sm" variant="orange" disabled={promoting} onClick={() => void handlePromoteStudents()}>
              {promoting && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
              Promote Students
            </Button>
          </CardContent>
        </Card>

        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle className="text-sm font-semibold">Fresh Academic Cycle — Backup &amp; Clear</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              Always download and verify an academic backup before clearing old student/faculty/lab records. HOD accounts, audit logs, and schema are preserved.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={backingUp} onClick={() => void handleDownloadBackup()}>
                {backingUp && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                Download Academic Backup
              </Button>
              <Button size="sm" variant="destructive" onClick={() => setAcademicClearOpen(true)}>
                Clear Academic Data
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Dialog open={academicClearOpen} onOpenChange={setAcademicClearOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Clear Academic Data</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              Requires a verified Academic Backup within the last 24 hours, HOD password reauthentication, and exact confirmation.
            </p>
            <div className="space-y-1">
              <Label>HOD / Admin Password</Label>
              <Input
                type="password"
                value={academicClearPassword}
                onChange={(e) => setAcademicClearPassword(e.target.value)}
                placeholder="Re-enter password"
              />
            </div>
            <div className="space-y-1">
              <Label>Type CLEAR ACADEMIC DATA to confirm</Label>
              <Input
                value={academicClearConfirm}
                onChange={(e) => setAcademicClearConfirm(e.target.value)}
                placeholder="CLEAR ACADEMIC DATA"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAcademicClearOpen(false)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={clearingAcademic || !academicClearPassword || academicClearConfirm !== "CLEAR ACADEMIC DATA"}
              onClick={() => void handleClearAcademicData()}
            >
              {clearingAcademic && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Clear Academic Data
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}

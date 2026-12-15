"use client";

import { useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Upload, FileText } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

export function AdminImport() {
  const [step, setStep] = useState<"upload" | "preview" | "confirm">("upload");
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<any>(null);
  const [importId, setImportId] = useState<string | null>(null);
  const [academicYear, setAcademicYear] = useState("");
  const [batch, setBatch] = useState("");
  const [year, setYear] = useState("");
  const [semester, setSemester] = useState("");
  const [uploading, setUploading] = useState(false);
  const [importType, setImportType] = useState<"students" | "faculty" | "sections">("students");

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);
    setUploading(true);

    const formData = new FormData();
    formData.append("file", f);
    formData.append("academicYear", academicYear);
    formData.append("batch", batch);
    formData.append("year", year);
    formData.append("semester", semester);
    formData.append("source", importType === "students" ? "CSV" : "CSV");

    try {
      const res = await api.post("/import/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setParsed(res.data.data.parsed);
      setImportId(res.data.data.importId);
      setStep("preview");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function confirmImport() {
    if (!importId) return;
    try {
      const endpoint = importType === "students"
        ? "/import/students/confirm"
        : importType === "faculty"
        ? "/import/faculty/confirm"
        : "/import/sections/confirm";

      await api.post(endpoint, {
        importId,
        academicYear,
        batch,
        year,
        semester,
      });
      toast.success("Import completed successfully");
      setStep("upload");
      setFile(null);
      setParsed(null);
      setImportId(null);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Import failed");
    }
  }

  return (
    <PageShell title="Academic Records Import" subtitle="Upload CSV/PDF files for student, faculty, and section records">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-semibold text-dark-espresso">Import Configuration</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="importType">Import Type</Label>
              <select
                id="importType"
                value={importType}
                onChange={(e) => setImportType(e.target.value as any)}
                className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
              >
                <option value="students">Student Records</option>
                <option value="faculty">Faculty Records</option>
                <option value="sections">Section Master</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="academicYear">Academic Year</Label>
                <Input id="academicYear" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} placeholder="2024-25" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="batch">Batch</Label>
                <Input id="batch" value={batch} onChange={(e) => setBatch(e.target.value)} placeholder="2024" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="year">Year</Label>
                <Input id="year" type="number" value={year} onChange={(e) => setYear(e.target.value)} placeholder="3" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="semester">Semester</Label>
                <Input id="semester" type="number" value={semester} onChange={(e) => setSemester(e.target.value)} placeholder="2" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold text-dark-espresso">File Upload</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="border-2 border-dashed border-border rounded-lg p-8 text-center hover:border-dark-espresso transition-colors">
              <Upload className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm text-muted-foreground">Click to upload or drag and drop</p>
              <p className="text-xs text-muted-foreground">CSV, PDF, Excel (max 10MB)</p>
              <input
                type="file"
                className="hidden"
                onChange={handleUpload}
                accept=".csv,.pdf,.xlsx,.xls"
              />
            </div>

            {file && (
              <div className="space-y-2">
                <div className="flex items-center justify-between p-3 rounded border border-border bg-secondary/50">
                  <span className="text-sm text-muted-foreground truncate">{file.name}</span>
                  <span className="text-xs text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</span>
                </div>
                <div className="flex items-center justify-between p-3 rounded border border-border bg-secondary/50">
                  <span className="text-sm text-muted-foreground">Academic Year</span>
                  <span className="text-xs font-medium text-dark-espresso">{academicYear || "—"}</span>
                </div>
                <div className="flex items-center justify-between p-3 rounded border border-border bg-secondary/50">
                  <span className="text-sm text-muted-foreground">Batch / Year / Sem</span>
                  <span className="text-xs font-medium text-dark-espresso">{batch} / {year} / {semester}</span>
                </div>
              </div>
            )}

            {step === "preview" && parsed && (
              <div className="space-y-2">
                <div className="p-3 rounded border border-success bg-success/5">
                  <div className="flex items-center gap-2 mb-2">
                    <FileText className="h-4 w-4 text-success" />
                    <span className="text-sm font-semibold text-dark-espresso">File Parsed Successfully</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {parsed.count} rows detected. Headers: {parsed.headers?.join(", ") || "N/A"}
                  </p>
                </div>
                <Button variant="orange" className="w-full" disabled={uploading}>
                  {uploading ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Confirm Import
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}

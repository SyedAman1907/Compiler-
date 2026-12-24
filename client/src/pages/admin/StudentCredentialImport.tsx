"use client";

import { useState, useCallback, useRef } from "react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Upload, FileText, AlertTriangle, CheckCircle2, Loader2, Download } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

type Step = "upload" | "preview" | "confirm" | "done";

interface ImportRecord {
  rowNumber: number;
  registrationNumber: string | null;
  studentName: string | null;
  dateOfBirth: string | null;
  dateOfBirthRaw: string | null;
  dateParsed: string | null;
  academicBatch: string | null;
  year: number | null;
  semester: number | null;
  section: string | null;
  group: string | null;
  department: string | null;
  email: string | null;
  mobileNumber: string | null;
  status: "valid" | "invalid" | "duplicate" | "unmatched" | "ambiguous";
  reason: string | null;
}

interface ImportPreview {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  matchedRows: number;
  unmatchedRows: number;
  readyRows: number;
  records: ImportRecord[];
  errors: Array<{ rowNumber: number; registrationNumber: string | null; dob: string | null; error: string }>;
}

export function StudentCredentialImport() {
  const [step, setStep] = useState<Step>("upload");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const statusLabel: Record<string, string> = {
    valid: "Ready to import",
    invalid: "Invalid",
    duplicate: "Duplicate account",
    unmatched: "Not in student records",
    ambiguous: "Ambiguous date",
  };

  const statusColor: Record<string, string> = {
    valid: "text-dark-espresso",
    invalid: "text-destructive",
    duplicate: "text-warning",
    unmatched: "text-muted-foreground",
    ambiguous: "text-warning",
  };

  const processSelectedFile = useCallback(async (f: File) => {
    const ext = f.name.toLowerCase();
    if (!ext.endsWith(".xlsx") && !ext.endsWith(".xls") && !ext.endsWith(".csv")) {
      toast.error("Only .xlsx, .xls and .csv files are allowed");
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      toast.error("File exceeds 10 MB maximum size");
      return;
    }
    setFile(f);
    setUploading(true);
    setUploadProgress(0);
    try {
      const formData = new FormData();
      formData.append("file", f);
      const res = await api.post("/hod/import/preview", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress: (evt) => {
          if (evt.total) setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        },
      });
      setPreview(res.data.data);
      setStep("preview");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Upload failed");
    } finally {
      setUploading(false);
    }
  }, []);

  const handleUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0];
      if (!f) return;
      await processSelectedFile(f);
      e.target.value = "";
    },
    [processSelectedFile]
  );

  const downloadRejected = useCallback(() => {
    if (!preview) return;
    const rejected = preview.records.filter((r) => r.status !== "valid");
    if (rejected.length === 0) return;
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = "Row Number,Registration Number,Student Name,DOB,Status,Reason\n";
    const lines = rejected
      .map((r) =>
        [r.rowNumber, r.registrationNumber, r.studentName, r.dateOfBirthRaw || r.dateOfBirth, r.status, r.reason]
          .map(escape)
          .join(",")
      )
      .join("\n");
    const blob = new Blob([header + lines], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rejected-student-records.csv";
    a.click();
    URL.revokeObjectURL(url);
  }, [preview]);

  const confirmImport = useCallback(async () => {
    if (!preview) return;
    setConfirming(true);
    try {
      const recordsToImport = preview.records.filter((r) => r.status === "valid");
      const res = await api.post("/hod/import/confirm", {
        fileName: file?.name || "upload.xlsx",
        records: recordsToImport,
      });
      toast.success(`Imported ${res.data.data.imported} student credential(s) successfully.`);
      setStep("done");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Import failed");
    } finally {
      setConfirming(false);
    }
  }, [preview, file]);

  const downloadTemplate = () => {
    const headers = "Registration Number,Date of Birth,Student Name,Academic Batch,Year,Semester,Section,Group,Department,Email,Mobile Number\n";
    const sample = "24CS3A0001,01/05/2004,Alice Smith,2024,3,2,A,A,Computer Science & Engineering,alice@college.edu,+919876543210\n";
    const blob = new Blob([headers + sample], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "student-credentials-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <PageShell title="Student Credentials Import" subtitle="Import student registration numbers and Date of Birth credentials via Excel/CSV">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: upload & config */}
        <div className="lg:col-span-4 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold text-dark-espresso">File Upload</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void processSelectedFile(f);
                }}
                className={`cursor-pointer border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
                  dragActive ? "border-[#F58220] bg-orange-50/40" : "border-border hover:border-[#064E3B]"
                }`}
              >
                {uploading ? (
                  <Loader2 className="h-8 w-8 animate-spin text-[#064E3B] mx-auto mb-2" />
                ) : (
                  <Upload className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                )}
                <p className="text-sm font-medium text-foreground">
                  {uploading ? `Uploading... ${uploadProgress}%` : "Click to upload or drag and drop"}
                </p>
                <p className="text-xs text-muted-foreground mt-1">CSV, XLSX, XLS (max 10MB)</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={handleUpload}
                  accept=".csv,.xlsx,.xls"
                />
              </div>

              <Button
                variant="outline"
                onClick={downloadTemplate}
                className="w-full text-sm"
                disabled={uploading}
              >
                <Download className="mr-2 h-3 w-3" /> Download Template
              </Button>

              {file && (
                <div className="space-y-2 p-3 rounded border border-border bg-secondary/50">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground truncate">{file.name}</span>
                    <span className="text-xs font-medium text-dark-espresso">
                      {(file.size / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Required columns: Registration Number, Date of Birth
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold text-dark-espresso">Column Mapping</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground mb-4">
                The importer automatically detects common column names (Roll Number, Reg No, DOB, etc.).
              </p>
              <div className="space-y-2">
                <div className="flex items-center gap-2 p-2 rounded border border-border bg-background">
                  <span className="w-8 text-xs font-medium text-dark-espresso">Reg No</span>
                  <span className="flex-1 text-xs text-muted-foreground">Registration Number, Roll Number, Reg No, Hall Ticket Number</span>
                </div>
                <div className="flex items-center gap-2 p-2 rounded border border-border bg-background">
                  <span className="w-8 text-xs font-medium text-dark-espresso">DOB</span>
                  <span className="flex-1 text-xs text-muted-foreground">DOB, Date of Birth (DD/MM/YYYY)</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: preview & confirm */}
        <div className="lg:col-span-8 space-y-6">
          {step === "upload" && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-semibold text-dark-espresso">Upload a file to begin</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  Upload an Excel or CSV file containing student registration numbers and their Date of Birth.
                  Credentials are verified against official student records before import.
                </p>
              </CardContent>
            </Card>
          )}

          {step === "preview" && preview && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <div>
                  <CardTitle className="text-sm font-semibold text-dark-espresso">Import Preview</CardTitle>
                  <CardDescription>
                    {preview.totalRows} rows &bull; {preview.validRows} valid &bull; {preview.invalidRows} invalid &bull; {preview.duplicateRows} duplicates &bull; {preview.unmatchedRows} unmatched
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={() => setStep("upload")}>
                  Upload another file
                </Button>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left border-b border-border">
                        <th className="pb-2 text-xs font-semibold text-muted-foreground">Row</th>
                        <th className="pb-2 text-xs font-semibold text-muted-foreground">Reg Number</th>
                        <th className="pb-2 text-xs font-semibold text-muted-foreground">Student Name</th>
                        <th className="pb-2 text-xs font-semibold text-muted-foreground">DOB</th>
                        <th className="pb-2 text-xs font-semibold text-muted-foreground">Section / Group</th>
                        <th className="pb-2 text-xs font-semibold text-muted-foreground">Status</th>
                        <th className="pb-2 text-xs font-semibold text-muted-foreground text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {preview.records.map((r) => (
                        <tr key={r.rowNumber} className="text-left">
                          <td className="py-2 text-xs text-muted-foreground">#{r.rowNumber}</td>
                          <td className="py-2 text-xs font-medium text-dark-espresso truncate">{r.registrationNumber}</td>
                          <td className="py-2 text-xs text-muted-foreground truncate">{r.studentName || "—"}</td>
                          <td className="py-2 text-xs text-muted-foreground truncate">{r.dateOfBirth}</td>
                          <td className="py-2 text-xs text-muted-foreground truncate">
                            {r.section || "—"} / {r.group || "—"}
                          </td>
                          <td className="py-2 text-xs">
                            <span className={`px-2 py-1 rounded text-xs font-medium ${statusColor[r.status]}`}>
                              {statusLabel[r.status]}
                            </span>
                          </td>
                          <td className="py-2 text-xs text-right">
                            {r.reason && (
                              <span className="text-destructive" title={r.reason}>
                                <AlertTriangle className="mr-1 h-3 w-3" /> {r.reason}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {preview.errors.length > 0 && (
                  <div className="rounded border border-destructive bg-destructive/5 p-3">
                    <div className="flex items-start gap-2 mb-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 text-destructive" />
                      <span className="text-sm font-medium text-destructive">Records requiring attention</span>
                    </div>
                    <ul className="text-xs text-destructive/80 list-disc list-inside space-y-1">
                      {preview.errors.slice(0, 5).map((e) => (
                        <li key={e.rowNumber}>
                          Row {e.rowNumber}{e.registrationNumber ? ` (${e.registrationNumber})` : ""}: {e.error}
                        </li>
                      ))}
                      {preview.errors.length > 5 && <li>...and {preview.errors.length - 5} more</li>}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-4">
                  <span className="text-xs font-semibold text-dark-espresso">
                    {preview.readyRows} record(s) ready to import
                  </span>
                  <div className="flex items-center gap-2">
                    {preview.records.some((r) => r.status !== "valid") && (
                      <Button variant="outline" size="sm" onClick={downloadRejected}>
                        <Download className="mr-1.5 h-3.5 w-3.5" /> Download Rejected Rows
                      </Button>
                    )}
                    <Button
                      disabled={preview.readyRows === 0 || confirming}
                      onClick={confirmImport}
                      className="bg-dark-espresso text-white hover:bg-dark-espresso/90 disabled:opacity-60"
                    >
                      {confirming ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Confirm Import
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {step === "done" && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-semibold text-dark-espresso">Import Complete</CardTitle>
              </CardHeader>
              <CardContent className="text-center py-10">
                <CheckCircle2 className="mx-auto h-10 w-10 text-dark-espresso mb-3" />
                <h3 className="text-sm font-semibold text-dark-espresso mb-1">Credentials imported</h3>
                <p className="text-xs text-muted-foreground mb-4">
                  Students can now sign in using their registration number and Date of Birth.
                </p>
                <Button onClick={() => { setStep("upload"); setPreview(null); setFile(null); }} className="bg-dark-espresso text-white">
                  Import Another File
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </PageShell>
  );
}

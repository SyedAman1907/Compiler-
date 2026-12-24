"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Code2, Download, Loader2, Users } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "sonner";
import { Student360Modal } from "@/components/academic/AcademicIntelligencePanels";

const LANG_OPTIONS = ["ALL", "C", "CPP", "JAVA", "PYTHON", "PYTHON_ML", "JAVASCRIPT"];
const ACTIVITY_OPTIONS = ["ALL", "PRACTICE", "LAB", "CONTEST", "BATTLE"];

export function HodLanguageAnalytics() {
  const [language, setLanguage] = useState("ALL");
  const [year, setYear] = useState("");
  const [semester, setSemester] = useState("");
  const [section, setSection] = useState("");
  const [group, setGroup] = useState("");
  const [activityType, setActivityType] = useState("ALL");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedRegNo, setSelectedRegNo] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["hod-language-analytics", language, year, semester, section, group, activityType, startDate, endDate],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (language !== "ALL") params.set("language", language);
      if (year) params.set("year", year);
      if (semester) params.set("semester", semester);
      if (section) params.set("section", section);
      if (group) params.set("group", group);
      if (activityType !== "ALL") params.set("activityType", activityType);
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      const res = await api.get(`/portal/hod/language-analytics?${params.toString()}`);
      return res.data?.data;
    },
  });

  const handleExport = async () => {
    try {
      const params = new URLSearchParams();
      if (language !== "ALL") params.set("language", language);
      if (year) params.set("year", year);
      if (semester) params.set("semester", semester);
      if (section) params.set("section", section);
      if (group) params.set("group", group);
      if (activityType !== "ALL") params.set("activityType", activityType);
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      const res = await api.get(`/portal/hod/language-analytics/export?${params.toString()}`, {
        responseType: "blob",
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `rgmcse-language-analytics-${language.toLowerCase()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Language analytics CSV exported");
    } catch {
      toast.error("Failed to export language analytics");
    }
  };

  return (
    <PageShell
      title="Programming Language Analytics"
      subtitle="Normalized language usage, acceptance rates, preferred languages, and multi-language student tracking"
    >
      <div className="space-y-6">
        <Card>
          <CardHeader className="pb-3 flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Code2 className="h-4 w-4 text-[#FF6D24]" />
              Filters &amp; Export
            </CardTitle>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-xs">
                <Users className="h-3 w-3 mr-1" /> Multi-language Students: {data?.multiLanguageStudents ?? 0}
              </Badge>
              <Button size="sm" variant="outline" onClick={() => void handleExport()} className="gap-1.5">
                <Download className="h-3.5 w-3.5" /> Export Excel / CSV
              </Button>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
            <select value={language} onChange={(e) => setLanguage(e.target.value)} className="rounded-md border bg-background px-2 py-1.5">
              {LANG_OPTIONS.map((l) => (
                <option key={l} value={l}>{l === "ALL" ? "All Languages" : l}</option>
              ))}
            </select>
            <select value={activityType} onChange={(e) => setActivityType(e.target.value)} className="rounded-md border bg-background px-2 py-1.5">
              {ACTIVITY_OPTIONS.map((a) => (
                <option key={a} value={a}>{a === "ALL" ? "All Activities" : a}</option>
              ))}
            </select>
            <select value={year} onChange={(e) => setYear(e.target.value)} className="rounded-md border bg-background px-2 py-1.5">
              <option value="">All Years</option>
              <option value="2">II Year</option>
              <option value="3">III Year</option>
            </select>
            <select value={semester} onChange={(e) => setSemester(e.target.value)} className="rounded-md border bg-background px-2 py-1.5">
              <option value="">All Semesters</option>
              <option value="1">Sem 1</option>
              <option value="2">Sem 2</option>
            </select>
            <Input value={section} onChange={(e) => setSection(e.target.value)} placeholder="Section (A/B/C)" className="h-8 text-xs" />
            <Input value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Group (A/B)" className="h-8 text-xs" />
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-8 text-xs" />
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-8 text-xs" />
          </CardContent>
        </Card>

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {(data?.languages || []).map((l: any) => (
                <Card
                  key={l.language}
                  onClick={() => setLanguage(language === l.language ? "ALL" : l.language)}
                  className={`cursor-pointer transition-colors ${language === l.language ? "border-[#FF6D24] bg-amber-50/40 dark:bg-amber-950/20" : ""}`}
                >
                  <CardContent className="p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm">{l.language}</span>
                      <Badge variant="secondary" className="text-[10px]">{l.acceptanceRate}% AC</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">Students: <strong className="text-foreground">{l.uniqueStudents}</strong></div>
                    <div className="text-xs text-muted-foreground">Solved: <strong className="text-foreground">{l.uniqueProblemsSolved}</strong></div>
                    <div className="text-[11px] text-muted-foreground">{l.acceptedSubmissions}/{l.totalSubmissions} subs</div>
                  </CardContent>
                </Card>
              ))}
            </div>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  Student Language Breakdown ({data?.students?.length ?? 0})
                </CardTitle>
                <p className="text-xs text-muted-foreground">{data?.preferredRule}</p>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Reg. No</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Year / Sec</TableHead>
                      <TableHead>Preferred</TableHead>
                      <TableHead>Languages Used</TableHead>
                      <TableHead>Accepted / Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(data?.students || []).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">
                          No submissions match the selected filters.
                        </TableCell>
                      </TableRow>
                    ) : (
                      (data?.students || []).map((s: any) => (
                        <TableRow key={s.registrationNumber} className="cursor-pointer hover:bg-muted/40" onClick={() => setSelectedRegNo(s.registrationNumber)}>
                          <TableCell className="font-mono text-xs font-semibold text-primary">{s.registrationNumber}</TableCell>
                          <TableCell className="text-xs">{s.fullName}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{s.year}-{s.semester} • {s.section}</TableCell>
                          <TableCell><Badge variant="outline" className="text-[10px]">{s.preferredLanguage || "—"}</Badge></TableCell>
                          <TableCell className="text-xs">{(s.languagesUsed || []).join(", ")}</TableCell>
                          <TableCell className="text-xs">{s.acceptedSubmissions} / {s.totalSubmissions}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </>
        )}
      </div>
      <Student360Modal registrationNumber={selectedRegNo} onClose={() => setSelectedRegNo(null)} />
    </PageShell>
  );
}

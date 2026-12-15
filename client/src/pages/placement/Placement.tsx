"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Briefcase, FileText, Play, Database, Code, Layers, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";

const CATEGORIES = [
  { key: "dsa", label: "DSA Roadmaps", icon: Target },
  { key: "company", label: "Company Questions", icon: Briefcase },
  { key: "aptitude", label: "Aptitude", icon: FileText },
  { key: "mcq", label: "Technical MCQs", icon: FileText },
  { key: "sql", label: "SQL Challenges", icon: Database },
  { key: "java", label: "Java Challenges", icon: Code },
  { key: "python", label: "Python Challenges", icon: Code },
  { key: "cs-core", label: "DBMS/OS/CN/OOP", icon: Layers },
  { key: "lld", label: "LLD Challenges", icon: Layers },
  { key: "hld", label: "HLD Challenges", icon: Layers },
] as const;

export function Placement() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<typeof CATEGORIES[number]["key"]>("dsa");
  const [company, setCompany] = useState("");

  const { data: roadmaps, isLoading } = useQuery({
    queryKey: ["placement-roadmaps"],
    queryFn: async () => {
      const res = await api.get("/placement/roadmaps");
      return res.data.data || [];
    },
    enabled: Boolean(user),
  });

  const { data: questions, isLoading: qLoading } = useQuery({
    queryKey: ["placement-questions", company],
    queryFn: async () => {
      const res = await api.get("/placement/questions", { params: { company: company || undefined } });
      return res.data.data?.questions || res.data.data || [];
    },
    enabled: Boolean(user),
  });

  const attemptMCQ = useMutation({
    mutationFn: async () => {
      const res = await api.post("/placement/attempt-mcq", {});
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["placement-questions"] });
      toast.success("MCQ attempt recorded");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Attempt failed"),
  });

  if (!user) return <div className="p-4">Authentication required</div>;
  if (isLoading || qLoading) return <div className="p-4">Loading placement content...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Placement Preparation</h1>
          <p className="text-muted-foreground">Company-style practice, assessments, and readiness reports</p>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-2">
        {CATEGORIES.map((c) => (
          <Button
            key={c.key}
            variant={activeTab === c.key ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveTab(c.key)}
          >
            <c.icon className="mr-2 h-3 w-3" />
            {c.label}
          </Button>
        ))}
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
          {activeTab === "dsa" && (
            <Card>
              <CardHeader>
                <CardTitle>DSA Roadmaps</CardTitle>
              </CardHeader>
              <CardContent>
                {roadmaps?.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No roadmaps available.</p>
                ) : (
                  <div className="space-y-3">
                    {roadmaps.map((r: any) => (
                      <Card key={r.id} className="p-3 border-none bg-background hover:bg-accent/50 transition">
                        <div className="text-sm font-medium">{r.title}</div>
                        <p className="text-xs text-muted-foreground">{r.description || ""}</p>
                        <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                          <span>{r.targetRole}</span>
                          <span>{r.weeks} weeks</span>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {activeTab === "company" && (
            <Card>
              <CardHeader>
                <CardTitle>Company-Style Questions</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <Input placeholder="Filter by company..." value={company} onChange={(e) => setCompany(e.target.value)} />
                {questions?.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No questions found.</p>
                ) : (
                  <div className="space-y-2">
                    {questions.slice(0, 10).map((q: any) => (
                      <Card key={q.id} className="p-3 border-none bg-background cursor-pointer hover:bg-accent/50 transition" onClick={() => {}}>
                        <div className="text-sm font-medium">{q.title}</div>
                        <p className="text-xs text-muted-foreground">{q.description?.slice(0, 100)}...</p>
                        <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                          {q.company && <span>{q.company}</span>}
                          <Badge variant="secondary" className="text-xs">{q.difficulty}</Badge>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {activeTab === "sql" && (
            <Card>
              <CardHeader>
                <CardTitle>SQL Challenges</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">Practice SQL queries commonly asked in placements.</p>
                <Button onClick={() => {}}>Go to SQL Arena</Button>
              </CardContent>
            </Card>
          )}

          {activeTab === "mcq" && (
            <Card>
              <CardHeader>
                <CardTitle>Technical MCQs</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">Multiple-choice assessments for core CS subjects.</p>
                <Button onClick={() => attemptMCQ.mutate()} disabled={attemptMCQ.isPending}>
                  {attemptMCQ.isPending ? "Recording..." : "Attempt MCQ Assessment"}
                </Button>
              </CardContent>
            </Card>
          )}

          {(!["dsa", "company", "sql", "mcq"].includes(activeTab)) && (
            <Card>
              <CardHeader>
                <CardTitle>{activeTab.toUpperCase()}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">Practice {activeTab} placement content.</p>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="lg:col-span-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Readiness Report</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">Get your placement readiness score and recommendations.</p>
              <Button className="w-full" onClick={() => {}}>
                <Play className="mr-2 h-3 w-3" /> Generate Report
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>AI Mock Interview</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">Practice technical and behavioral interviews.</p>
              <Button className="w-full" onClick={() => {}}>
                <Target className="mr-2 h-3 w-3" /> Start Interview
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

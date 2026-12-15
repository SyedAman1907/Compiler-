"use client";

import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Sparkles, Bot, FileText, Clock, Users, GraduationCap, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";

type TabKey = "problems" | "review" | "roadmap" | "interview" | "report";

const TAB_OPTIONS: { key: TabKey; label: string; icon: React.ElementType }[] = [
  { key: "problems", label: "Generate Problem", icon: Bot },
  { key: "review", label: "Code Review", icon: FileText },
  { key: "roadmap", label: "Learning Roadmap", icon: GraduationCap },
  { key: "interview", label: "Mock Interview", icon: Users },
  { key: "report", label: "Weekly Report", icon: Clock },
];

export function AICoach() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"problems" | "review" | "roadmap" | "interview" | "report">("problems");
  const [config, setConfig] = useState<{ configured: boolean; provider: string } | null>(null);

  const { data: configStatus } = useQuery({
    queryKey: ["ai-config"],
    queryFn: async () => {
      const res = await api.get("/ai-coach/config");
      return res.data.data;
    },
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (configStatus) setConfig(configStatus);
  }, [configStatus]);

  const generateProblem = useMutation({
    mutationFn: async () => {
      const res = await api.post("/ai-coach/generate-problem", {
        difficulty: "MEDIUM",
        topic: "arrays",
        tags: ["array", "hashmap"],
      });
      return res.data.data;
    },
    onSuccess: () => {
      toast.success("Problem generated (pending review)");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Generation failed"),
  });

  if (!user) return <div className="p-4">Authentication required</div>;

  const isConfigured = config?.configured ?? false;
  const provider = config?.provider ?? "none";

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">AI Learning Coach</h1>
          <p className="text-muted-foreground">AI-powered problem generation, code review, roadmaps and mock interviews</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={isConfigured ? "secondary" : "destructive"} size="sm">
            {isConfigured ? "AI Configured" : "AI Not Configured"}
          </Badge>
          <span className="text-xs text-muted-foreground">{provider}</span>
        </div>
      </div>

      <div className="flex gap-2 flex-wrap">
        {TAB_OPTIONS.map((t) => (
          <Button
            key={t.key}
            variant={tab === t.key ? "default" : "outline"}
            size="sm"
            onClick={() => setTab(t.key)}
            disabled={!isConfigured}
          >
            <t.icon className="mr-2 h-3 w-3" />
            {t.label}
          </Button>
        ))}
      </div>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>
            {tab === "problems" ? "Generate Problem" : tab === "review" ? "Code Review" : tab === "roadmap" ? "Learning Roadmap" : tab === "interview" ? "Mock Interview" : "Weekly Report"}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!isConfigured && (
            <div className="p-4 rounded-lg bg-amber-50 border border-amber-100">
              <ShieldAlert className="mr-2 h-4 w-4 text-amber-600" />
              <span className="text-sm text-amber-800">
                AI features require GEMINI_API_KEY or GROQ_API_KEY. Configure in .env and restart the backend.
              </span>
            </div>
          )}
          {tab === "problems" && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Generated problems require manual approval before publishing in contests.
              </p>
              <Button
                onClick={() => generateProblem.mutate()}
                disabled={generateProblem.isPending || !isConfigured}
              >
                {generateProblem.isPending ? "Generating..." : "Generate Sample Problem"}
              </Button>
            </div>
          )}
          {tab === "review" && (
            <div className="space-y-4">
              <label className="text-sm font-medium">Code</label>
              <textarea className="font-mono text-sm w-full border rounded p-2" rows={6} placeholder="Paste code to review..." />
              <Button disabled={!isConfigured}>Review Code</Button>
            </div>
          )}
          {tab === "roadmap" && (
            <div className="space-y-4">
              <Input placeholder="Target role (e.g. SDE)" />
              <Input placeholder="Target company (optional)" />
              <Button disabled={!isConfigured}>Generate Roadmap</Button>
            </div>
          )}
          {tab === "interview" && (
            <div className="space-y-4">
              <Input placeholder="Job role" />
              <Input placeholder="Experience level" />
              <Button disabled={!isConfigured}>Start Mock Interview</Button>
            </div>
          )}
          {tab === "report" && (
            <div className="space-y-4">
              <Button>Generate Weekly Performance Report</Button>
            </div>
          )}
        </CardContent>
      </Card>

      {!isConfigured && (
        <Card>
          <CardHeader>
            <CardTitle>Configuration</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Set GEMINI_API_KEY or GROQ_API_KEY in your backend .env file and restart the server to enable AI features.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

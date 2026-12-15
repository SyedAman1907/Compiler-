"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Bug, Play, RefreshCw, Copy, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";

const LANGUAGES = [
  { value: "PYTHON", label: "Python" },
  { value: "JAVA", label: "Java" },
  { value: "CPP", label: "C++" },
  { value: "C", label: "C" },
  { value: "JAVASCRIPT", label: "JavaScript" },
] as const;

export function DebuggingArena() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState<"PYTHON" | "JAVA" | "CPP" | "C" | "JAVASCRIPT">("PYTHON");
  const [errorMessage, setErrorMessage] = useState("");
  const [problemDescription, setProblemDescription] = useState("");

  const { data: sessions, isLoading } = useQuery({
    queryKey: ["debugging-sessions"],
    queryFn: async () => {
      const res = await api.get("/debugging/sessions");
      return res.data.data || [];
    },
    enabled: Boolean(user),
  });

  const debugCode = useMutation({
    mutationFn: async () => {
      const res = await api.post("/ai-coach/debug-code", {
        code,
        language,
        errorMessage,
        problemDescription,
      });
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["debugging-sessions"] });
      toast.success("Debugging assistance generated");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Debugging failed"),
  });

  if (!user) return <div className="p-4">Authentication required</div>;
  if (isLoading) return <div className="p-4">Loading...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Debugging Arena</h1>
          <p className="text-muted-foreground">Get AI-powered debugging assistance for your code</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bug className="h-4 w-4" /> Debug Your Code
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Language</label>
                <div className="flex gap-2">
                  {LANGUAGES.map((l) => (
                    <Button
                      key={l.value}
                      variant={language === l.value ? "default" : "outline"}
                      size="sm"
                      onClick={() => setLanguage(l.value)}
                    >
                      {l.label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Code</label>
                <textarea
                  className="font-mono text-sm w-full border rounded p-2"
                  value={code}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setCode(e.target.value)}
                  rows={10}
                  placeholder="Paste your code here..."
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Error Message (optional)</label>
                <textarea
                  className="font-mono text-sm w-full border rounded p-2"
                  value={errorMessage}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setErrorMessage(e.target.value)}
                  rows={3}
                  placeholder="Paste the compiler/runtime error..."
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Problem Description (optional)</label>
                <textarea
                  className="font-mono text-sm w-full border rounded p-2"
                  value={problemDescription}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setProblemDescription(e.target.value)}
                  rows={3}
                  placeholder="Describe the problem you're solving..."
                />
              </div>
            </CardContent>
            <CardFooter>
              <Button onClick={() => debugCode.mutate()} disabled={debugCode.isPending || !code}>
                {debugCode.isPending ? "Analyzing..." : "Get Debugging Assistance"}
                <Play className="ml-2 h-4 w-4" />
              </Button>
            </CardFooter>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Recent Sessions</CardTitle>
            </CardHeader>
            <CardContent>
              {sessions?.length === 0 ? (
                <p className="text-sm text-muted-foreground">No debugging sessions yet.</p>
              ) : (
                <div className="space-y-2">
                  {sessions.slice(0, 10).map((s: any) => (
                    <Card key={s.id} className="p-3 border-none bg-background">
                      <div className="flex items-center justify-between">
                        <div className="text-sm">{s.title || "Debugging Session"}</div>
                        <Badge variant="secondary" className="text-xs">{s.type}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">{s.description || ""}</p>
                    </Card>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Tips</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="text-sm text-muted-foreground space-y-2 list-disc list-inside">
                <li>Paste the exact compiler or runtime error for best results.</li>
                <li>Include the problem description so the AI understands the intent.</li>
                <li>Review the suggested fix before applying it to your code.</li>
                <li>AI assistance is available outside of live contests.</li>
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Database, Play, RefreshCw, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";

export function SQLArena() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("SELECT * FROM ");
  const [dialect, setDialect] = useState("postgresql");

  const { data: challenges, isLoading } = useQuery({
    queryKey: ["sql-challenges"],
    queryFn: async () => {
      const res = await api.get("/placement/questions?type=CHALLENGE");
      return res.data.data?.questions || res.data.data || [];
    },
    enabled: Boolean(user),
  });

  const runSQL = useMutation({
    mutationFn: async () => {
      const res = await api.post("/submissions/run", {
        problemId: "sql-demo",
        language: "SQL",
        code: query,
        stdin: "",
      });
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sql-challenges"] });
      toast.success("Query executed");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Query failed"),
  });

  if (!user) return <div className="p-4">Authentication required</div>;
  if (isLoading) return <div className="p-4">Loading challenges...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">SQL Arena</h1>
          <p className="text-muted-foreground">Practice SQL queries against real database schemas</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Database className="h-4 w-4" /> SQL Query Editor
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-2">
                <label className="text-sm font-medium">Dialect</label>
                <Button
                  variant={dialect === "postgresql" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setDialect("postgresql")}
                >
                  PostgreSQL
                </Button>
                <Button
                  variant={dialect === "mysql" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setDialect("mysql")}
                >
                  MySQL
                </Button>
              </div>
              <textarea
                className="font-mono text-sm w-full border rounded p-2"
                value={query}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setQuery(e.target.value)}
                rows={8}
                placeholder="Write your SQL query here..."
              />
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Dialect: {dialect}</span>
              </div>
            </CardContent>
            <CardFooter>
              <Button onClick={() => runSQL.mutate()} disabled={runSQL.isPending}>
                {runSQL.isPending ? "Running..." : "Run Query"}
                <Play className="ml-2 h-4 w-4" />
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Results</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-48 overflow-auto border rounded bg-background p-2 font-mono text-xs">
                <p className="text-muted-foreground">Execute a query to see results.</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Challenges</CardTitle>
            </CardHeader>
            <CardContent>
              {challenges?.length === 0 ? (
                <p className="text-sm text-muted-foreground">No SQL challenges available.</p>
              ) : (
                <div className="space-y-2">
                  {challenges.slice(0, 8).map((c: any) => (
                    <Card key={c.id} className="p-3 border-none bg-background cursor-pointer hover:bg-accent/50 transition" onClick={() => {}}>
                      <div className="text-sm font-medium">{c.title}</div>
                      <p className="text-xs text-muted-foreground">{c.description || ""}</p>
                      <Badge variant="secondary" className="text-xs">{c.difficulty}</Badge>
                    </Card>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

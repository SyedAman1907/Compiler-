"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Code, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

const STATUS_VARIANT: Record<string, string> = {
  ACCEPTED: "default", WRONG_ANSWER: "destructive", COMPILATION_ERROR: "destructive",
  RUNTIME_ERROR: "destructive", TIME_LIMIT_EXCEEDED: "warning", MEMORY_LIMIT_EXCEEDED: "warning",
  QUEUED: "secondary", PROCESSING: "secondary", SYSTEM_ERROR: "destructive",
};

export function MySubmissions() {
  const { data, isLoading } = useQuery({
    queryKey: ["my-submissions"],
    queryFn: async () => {
      const res = await api.get("/submissions/my");
      return res.data.data.submissions || [];
    },
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center gap-2 mb-6">
        <Code className="h-5 w-5" />
        <h2 className="text-xl font-semibold">My Submissions</h2>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Problem</TableHead>
            <TableHead>Language</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Score</TableHead>
            <TableHead>Time</TableHead>
            <TableHead className="text-right">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((s: any) => (
            <TableRow key={s.id}>
              <TableCell className="font-medium">{s.problem?.title || "Unknown"}</TableCell>
              <TableCell>{s.language}</TableCell>
              <TableCell>
                <Badge variant={(STATUS_VARIANT[s.status as keyof typeof STATUS_VARIANT] || "secondary") as any}>
                  {s.status.replace(/_/g, " ").toLowerCase()}
                </Badge>
              </TableCell>
              <TableCell>{s.score}</TableCell>
              <TableCell>{s.submittedAt ? new Date(s.submittedAt).toLocaleString() : "—"}</TableCell>
              <TableCell className="text-right">
                <Button size="sm" variant="outline" asChild>
                  <Link to={`/submissions/${s.id}`}>View</Link>
                </Button>
              </TableCell>
            </TableRow>
          ))}
          {data.length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">No submissions yet.</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}

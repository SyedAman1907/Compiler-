"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Loader2, Plus, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function FacultyLabSessions() {
  const [loading, setLoading] = useState(true);
  const [labs, setLabs] = useState<any[]>([]);

  useEffect(() => {
    api.get("/faculty/lab-sessions")
      .then((res) => setLabs(res.data.data || []))
      .catch(() => setLabs([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Lab Sessions" subtitle="Create and manage laboratory sessions">
      <div className="flex items-center justify-between mb-4">
        <Button asChild>
          <a href="/faculty/lab-sessions/create">
            <Plus className="mr-2 h-4 w-4" /> Create Lab Session
          </a>
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : labs.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No lab sessions found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Session Title</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Section</TableHead>
                <TableHead>Start Time</TableHead>
                <TableHead className="w-1/5">Status</TableHead>
                <TableHead className="w-1/4">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {labs.map((lab) => (
                <TableRow key={lab.id}>
                  <TableCell className="font-medium">{lab.title}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{lab.subject || "General"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{lab.section || "—"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{lab.startTime || "—"}</TableCell>
                  <TableCell>
                    <Badge variant={lab.status === "ACTIVE" ? "success" : "secondary"}>
                      {lab.status || "Draft"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" asChild variant="outline">
                        <a href={`/faculty/lab-sessions/${lab.id}`}>View</a>
                      </Button>
                      <Button size="sm" asChild variant="outline">
                        <a href={`/faculty/lab-sessions/${lab.id}/edit`}>Edit</a>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}

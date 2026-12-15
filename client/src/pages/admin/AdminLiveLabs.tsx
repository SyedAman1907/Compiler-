"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Monitor } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminLiveLabs() {
  const [loading, setLoading] = useState(true);
  const [labs, setLabs] = useState<any[]>([]);

  useEffect(() => {
    api.get("/admin/live-labs")
      .then((res) => setLabs(res.data.data || []))
      .catch(() => setLabs([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Live Labs" subtitle="Monitor active laboratory sessions across the institution">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : labs.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No active lab sessions.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Session Title</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Section</TableHead>
                <TableHead>Faculty</TableHead>
                <TableHead className="w-1/5">Status</TableHead>
                <TableHead className="w-1/5">Participants</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {labs.map((lab) => (
                <TableRow key={lab.id}>
                  <TableCell className="font-medium">{lab.title}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{lab.subject}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{lab.section}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{lab.facultyName}</TableCell>
                  <TableCell>
                    <Badge variant={lab.status === "ACTIVE" ? "success" : "secondary"}>
                      {lab.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm font-medium">{lab.participantCount || 0}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}

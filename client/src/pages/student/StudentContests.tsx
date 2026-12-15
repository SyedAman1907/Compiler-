"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function StudentContests() {
  const [loading, setLoading] = useState(true);
  const [contests, setContests] = useState<any[]>([]);

  useEffect(() => {
    api.get("/student/contests")
      .then((res) => setContests(res.data.data || []))
      .catch(() => setContests([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Contests" subtitle="Participate in coding contests">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : contests.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No contests available.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Contest Title</TableHead>
                <TableHead>Organizer</TableHead>
                <TableHead className="w-1/5">Status</TableHead>
                <TableHead className="w-1/4">Start Time</TableHead>
                <TableHead className="w-1/4">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {contests.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.title}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{c.organizerName}</TableCell>
                  <TableCell>
                    <Badge variant={c.status === "LIVE" ? "success" : "secondary"}>
                      {c.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{c.startTime}</TableCell>
                  <TableCell>
                    <Button size="sm" asChild>
                      <a href={`/student/contests/${c.id}`}>Join</a>
                    </Button>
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

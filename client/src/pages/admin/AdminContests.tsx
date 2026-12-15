"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Trophy, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminContests() {
  const [loading, setLoading] = useState(true);
  const [contests, setContests] = useState<any[]>([]);

  useEffect(() => {
    api.get("/admin/contests")
      .then((res) => setContests(res.data.data || []))
      .catch(() => setContests([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Contest Management" subtitle="Manage institutional coding contests">
      <div className="flex items-center justify-between mb-4">
        <Button asChild>
          <a href="/admin/contests/create">
            <Plus className="mr-2 h-4 w-4" /> Create Contest
          </a>
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : contests.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No contests found.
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
                <TableHead className="w-1/4">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {contests.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.title}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{c.organizerName}</TableCell>
                  <TableCell>
                    <Badge variant={c.status === "LIVE" ? "success" : c.status === "UPCOMING" ? "secondary" : "outline"}>
                      {c.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{c.startTime}</TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" asChild variant="outline">
                        <a href={`/admin/contests/${c.id}`}>View</a>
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

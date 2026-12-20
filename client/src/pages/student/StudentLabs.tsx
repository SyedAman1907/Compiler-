"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function StudentLabs() {
  const [loading, setLoading] = useState(true);
  const [labs, setLabs] = useState<any[]>([]);

  useEffect(() => {
    api.get("/student/labs")
      .then((res) => setLabs(res.data.data || []))
      .catch(() => setLabs([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="My Laboratories" subtitle="Assigned laboratory sessions and programs">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : labs.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No laboratory sessions assigned.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Subject</TableHead>
                <TableHead>Faculty</TableHead>
                <TableHead className="w-1/5">Group / Section</TableHead>
                <TableHead className="w-1/5">Progress</TableHead>
                <TableHead className="w-1/5">Marks</TableHead>
                <TableHead className="w-1/4">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {labs.map((lab) => (
                <TableRow key={lab.id}>
                  <TableCell className="font-medium text-dark-espresso">{lab.subjectName}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{lab.facultyName}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {lab.group} / {lab.section || "—"}
                  </TableCell>
                  <TableCell>
                    <div className="w-full bg-secondary/50 rounded-full h-1.5">
                      <div className="bg-dark-espresso h-1.5 rounded-full" style={{ width: `${lab.progress || 0}%` }} />
                    </div>
                    <p className="text-xs text-muted-foreground">{lab.progress || 0}%</p>
                  </TableCell>
                  <TableCell className="text-sm font-medium text-dark-espresso">
                    {lab.marksObtained || 0} / {lab.maxMarks || 0}
                  </TableCell>
                  <TableCell>
                    <Button variant="orange" size="sm" asChild>
                      <a
                        href="/student/compiler"
                        onClick={(e) => {
                          const el = document.documentElement;
                          const req = el.requestFullscreen || (el as any).webkitRequestFullscreen || (el as any).msRequestFullscreen;
                          if (req) {
                            void req.call(el).catch(() => {});
                          }
                        }}
                      >
                        Open Lab
                      </a>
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

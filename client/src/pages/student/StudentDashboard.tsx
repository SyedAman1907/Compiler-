"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/services/api";
import { FileCode, Trophy, Clock, Play, Award, CheckCircle2, Loader2 } from "lucide-react";
import { useAuthStore } from "@/stores/authStore";

export function StudentDashboard() {
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<any>(null);
  const [labs, setLabs] = useState<any[]>([]);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      const [statsRes, labsRes] = await Promise.all([
        api.get("/student/dashboard"),
        api.get("/student/labs"),
      ]);
      setStats(statsRes.data.data || {});
      setLabs(labsRes.data.data || []);
    } catch {
      setStats({});
      setLabs([]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <PageShell title="Dashboard" subtitle="Your laboratory sessions and progress">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-semibold text-dark-espresso">Today's Labs</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-dark-espresso">{labs.length}</div>
            <p className="text-xs text-muted-foreground">Laboratory sessions today</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-semibold text-dark-espresso">Assigned Labs</CardTitle>
            <FileCode className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-dark-espresso">{stats?.totalLabs || 0}</div>
            <p className="text-xs text-muted-foreground">Total assigned laboratories</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-semibold text-dark-espresso">Completed</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-dark-espresso">{stats?.completedPrograms || 0}</div>
            <p className="text-xs text-muted-foreground">Programs completed</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-semibold text-dark-espresso">Total Marks</CardTitle>
            <Award className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-dark-espresso">{stats?.totalMarks || 0}</div>
            <p className="text-xs text-muted-foreground">Your cumulative marks</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-semibold text-dark-espresso">Your Laboratories</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : labs.length === 0 ? (
              <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
                No laboratory sessions assigned.
              </div>
            ) : (
              <div className="space-y-3">
                {labs.map((lab) => (
                  <Card key={lab.id} className="border border-border p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-sm font-medium text-dark-espresso">{lab.subjectName || "Laboratory"}</div>
                        <div className="text-xs text-muted-foreground">
                          Faculty: {lab.facultyName || "—"} &nbsp;|&nbsp;
                          Group: {lab.group} &nbsp;|&nbsp; Section: {lab.section || "Pending"}
                        </div>
                      </div>
                      <div className="text-right">
                        <Badge variant={lab.completed ? "success" : "secondary"}>
                          {lab.completed ? "Completed" : "Pending"}
                        </Badge>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-4">
                      <div className="text-sm text-muted-foreground">
                        {lab.programsCompleted || 0}/{lab.programsTotal || 0} programs
                      </div>
                      <Badge variant="outline" className="px-2 py-1">
                        Marks: {lab.marksObtained || 0}/{lab.maxMarks || 0}
                      </Badge>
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
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold text-dark-espresso">Your Rank</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between py-2 border-b border-border">
              <span className="text-sm text-muted-foreground">Position</span>
              <Badge variant="secondary" className="px-2 py-1">{stats?.rank || "—"}</Badge>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-border">
              <span className="text-sm text-muted-foreground">Problems Solved</span>
              <span className="text-sm font-medium text-dark-espresso">{stats?.problemsSolved || 0}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-sm text-muted-foreground">Submissions</span>
              <span className="text-sm font-medium text-dark-espresso">{stats?.totalSubmissions || 0}</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}

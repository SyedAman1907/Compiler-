"use client";

import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Timer, Play, Clock, Users } from "lucide-react";

export function LiveContestMonitoring() {
  const { contestId } = useParams();
  const { data: contest, isLoading } = useQuery({
    queryKey: ["contest", contestId],
    queryFn: async () => {
      const res = await api.get(`/contests/${contestId}`);
      return res.data.data;
    },
    enabled: !!contestId,
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Live Contest Monitoring</h2>
          <p className="text-sm text-muted-foreground">Monitor {contest?.title} in real time.</p>
        </div>
        <Badge variant={contest?.status === "LIVE" ? "default" : "secondary"}>
          {contest?.status.replace(/_/g, " ").toUpperCase()}
        </Badge>
      </div>
      <div className="grid md:grid-cols-4 gap-6 mb-8">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Registered</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{contest?._count?.registrations || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Problems</CardTitle>
            <FileTextIcon className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{contest?._count?.problems || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Starts</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{contest?.contestStartAt ? new Date(contest.contestStartAt).toLocaleString() : "—"}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Ends</CardTitle>
            <Timer className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{contest?.contestEndAt ? new Date(contest.contestEndAt).toLocaleString() : "—"}</div>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Live Activity</CardTitle>
          <CardDescription>Real-time submissions and leaderboard updates appear here.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-64 overflow-y-auto border border-border rounded-lg p-4 bg-muted/50">
            <p className="text-sm text-muted-foreground text-center mt-10">Start the contest to view live activity.</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function FileTextIcon({ className }: { className: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  );
}

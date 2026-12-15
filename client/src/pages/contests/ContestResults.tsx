"use client";

import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Trophy, Loader2, Users } from "lucide-react";

export function ContestResults() {
  const { contestId } = useParams();
  const { data, isLoading } = useQuery({
    queryKey: ["contest-results", contestId],
    queryFn: async () => {
      const res = await api.get(`/leaderboard/contest/${contestId}`);
      return res.data.data.data || [];
    },
    enabled: !!contestId,
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center gap-2 mb-6">
        <Trophy className="h-5 w-5" />
        <h2 className="text-xl font-semibold">Contest Results</h2>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Final Leaderboard</CardTitle>
          <CardDescription>Rankings are calculated and published by the admin.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rank</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Reg No.</TableHead>
                <TableHead>Section</TableHead>
                <TableHead>Score</TableHead>
                <TableHead>Solved</TableHead>
                <TableHead>Submissions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((e: any, i: number) => (
                <TableRow key={e.userId}>
                  <TableCell className="font-medium">
                    {i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : e.rank || i + 1}
                  </TableCell>
                  <TableCell>{e.name}</TableCell>
                  <TableCell>{e.registrationNumber}</TableCell>
                  <TableCell>{e.section}</TableCell>
                  <TableCell>{e.totalScore}</TableCell>
                  <TableCell>{e.problemsSolved}</TableCell>
                  <TableCell>{e.submissionCount}</TableCell>
                </TableRow>
              ))}
              {data.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">No results yet.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

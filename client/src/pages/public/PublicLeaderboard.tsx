"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Trophy, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Loader2 } from "lucide-react";

export function PublicLeaderboard() {
  const { data, isLoading } = useQuery({
    queryKey: ["global-leaderboard"],
    queryFn: async () => {
      const res = await api.get("/leaderboard/global");
      return res.data.data.data || [];
    },
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Global Leaderboard</h2>
          <p className="text-sm text-muted-foreground">Ranked by total XP across all practice problems.</p>
        </div>
        <div className="flex items-center gap-2">
          <Trophy className="h-6 w-6 text-warning" />
          <Users className="h-6 w-6" />
        </div>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Rank</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Reg No.</TableHead>
            <TableHead>Section</TableHead>
            <TableHead>XP</TableHead>
            <TableHead>Level</TableHead>
            <TableHead>Problems Solved</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((e: any, i: number) => (
            <TableRow key={e.userId}>
              <TableCell className="font-medium">{i + 1}</TableCell>
              <TableCell>{e.name}</TableCell>
              <TableCell>{e.registrationNumber}</TableCell>
              <TableCell>{e.section}</TableCell>
              <TableCell>{e.totalXp}</TableCell>
              <TableCell>{e.level}</TableCell>
              <TableCell>{e.problemsSolved}</TableCell>
            </TableRow>
          ))}
          {data.length === 0 && (
            <TableRow>
              <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                No leaderboard data yet.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}

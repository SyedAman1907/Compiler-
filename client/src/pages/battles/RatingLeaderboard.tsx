"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { Trophy, Users, ArrowUp, ArrowDown } from "lucide-react";

const DIVISIONS = [
  { value: "BEGINNER", label: "Beginner" },
  { value: "INTERMEDIATE", label: "Intermediate" },
  { value: "ADVANCED", label: "Advanced" },
  { value: "EXPERT", label: "Expert" },
  { value: "MASTER", label: "Master" },
  { value: "GRANDMASTER", label: "Grandmaster" },
] as const;

export function RatingLeaderboard() {
  const { user } = useAuthStore();
  const [division, setDivision] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);

  const { data: leaderboard, isLoading } = useQuery({
    queryKey: ["rating-leaderboard", division, page, limit],
    queryFn: async () => {
      const res = await api.get("/battles/leaderboard", {
        params: { page, limit, ...(division ? { division } : {}) },
      });
      return res.data.data;
    },
    enabled: Boolean(user),
  });

  const myRating = leaderboard?.users?.find((u: any) => u.userId === user?.id);

  if (!user) return <div className="p-4">Authentication required</div>;
  if (isLoading) return <div className="p-4 flex items-center justify-center">Loading leaderboard...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Rating Leaderboard</h1>
          <p className="text-muted-foreground">
            Competitive coding rankings based on Elo rating system
          </p>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 bg-muted p-2 rounded-lg">
            <Trophy className="h-4 w-4 text-[#FF6D24]" />
            <div>
              <div className="text-xs text-muted-foreground uppercase">Your Rating</div>
              <div className="text-sm font-bold">{myRating?.rating ?? 1000}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-muted p-2 rounded-lg">
            <Users className="h-4 w-4 text-muted-foreground" />
            <div>
              <div className="text-xs text-muted-foreground uppercase">Your Rank</div>
              <div className="text-sm font-bold">#{myRating?.rank ?? "-"}</div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <label className="text-sm font-medium">Division</label>
          <select
            value={division}
            onChange={(e) => {
              setDivision(e.target.value);
              setPage(1);
            }}
            className="input input-bordered w-48"
          >
            <option value="">All Divisions</option>
            {DIVISIONS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-sm font-medium">Per Page</label>
          <select
            value={limit}
            onChange={(e) => {
              setLimit(parseInt(e.target.value));
              setPage(1);
            }}
            className="input input-bordered w-32"
          >
            <option value="25">25</option>
            <option value="50">50</option>
            <option value="100">100</option>
          </select>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1 || !leaderboard}
            variant="outline"
          >
            Previous
          </Button>
          <Button
            onClick={() =>
              setPage((p) =>
                p + 1 > (leaderboard?.totalPages || 1) ? (leaderboard?.totalPages || 1) : p + 1
              )
            }
            disabled={
              page >= (leaderboard?.totalPages || 1) ||
              !leaderboard
            }
          >
            Next
          </Button>
          <span className="text-xs text-muted-foreground">
            Page {page} of {leaderboard?.totalPages || 1}
          </span>
        </div>
      </div>

      <Separator />

      {(leaderboard?.users?.length ?? 0) === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Trophy className="h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-sm font-medium">No players found</h3>
          <p className="text-sm text-muted-foreground">
            Complete battles to appear on the leaderboard.
          </p>
        </div>
      ) : (
        <div className="-mx-4 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-right">Rank</TableHead>
                <TableHead>Player</TableHead>
                <TableHead className="text-center">Division</TableHead>
                <TableHead className="text-right">Rating</TableHead>
                <TableHead className="text-right">Max Rating</TableHead>
                <TableHead className="text-right">Games</TableHead>
                <TableHead className="text-right">W/L/D</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leaderboard.users.map((u: any, idx: number) => {
                const isMe = u.userId === user.id;
                return (
                  <TableRow
                    key={u.userId}
                    className={isMe ? "bg-muted/50" : ""}
                  >
                    <TableCell className="text-right font-mono font-semibold">
                      #{u.rank}
                    </TableCell>
                    <TableCell className="flex items-center gap-2">
                      <div className={`h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold ${
                        u.rank === 1
                          ? "bg-yellow-200 text-yellow-800"
                          : u.rank === 2
                          ? "bg-gray-200 text-gray-800"
                          : u.rank === 3
                          ? "bg-orange-200 text-orange-800"
                          : "bg-muted/50 text-muted-foreground"
                      }`}>
                        {u.rank}
                      </div>
                      <div>
                        <div className={`text-sm font-medium ${isMe ? "font-bold" : ""}`}>
                          {u.name}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {u.registrationNumber || "N/A"}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-center text-xs">
                      <Badge variant="outline">{u.division}</Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono font-semibold">
                      {u.rating}
                    </TableCell>
                    <TableCell className="text-right text-sm text-muted-foreground">
                      {u.maxRating}
                    </TableCell>
                    <TableCell className="text-right text-sm font-mono">
                      {u.gamesPlayed}
                    </TableCell>
                    <TableCell className="text-right text-xs font-mono">
                      <span className="text-green-600">{u.gamesWon}</span>{"/"}
                      <span className="text-red-600">{u.gamesLost}</span>{"/"}
                      <span className="text-yellow-600">{u.gamesDrawn}</span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="border-t pt-4 text-xs text-muted-foreground">
        Rating changes are calculated server-side using the Elo system (K-factor: 32).
        Initial rating: 1000. Only ranked battles affect your rating.
      </div>
    </div>
  );
}

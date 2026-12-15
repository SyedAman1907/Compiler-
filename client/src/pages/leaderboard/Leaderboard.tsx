"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Trophy, Users, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";

const DIVISIONS = ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT", "MASTER", "GRANDMASTER"];

export function Leaderboard() {
  const { user } = useAuthStore();
  const [division, setDivision] = useState<string>("");

  const { data: ratings, isLoading } = useQuery({
    queryKey: ["leaderboard", division],
    queryFn: async () => {
      const res = await api.get("/rating/leaderboard", { params: { division: division || undefined } });
      return res.data.data || { users: [], total: 0 };
    },
    enabled: Boolean(user),
  });

  if (!user) return <div className="p-4">Authentication required</div>;
  if (isLoading) return <div className="p-4">Loading leaderboard...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Leaderboard</h1>
          <p className="text-muted-foreground">Global rating rankings by division</p>
        </div>
        <div className="flex gap-1">
          <Button variant="outline" size="sm" onClick={() => setDivision("")}>All</Button>
          {DIVISIONS.map((d) => (
            <Button
              key={d}
              variant={division === d ? "default" : "outline"}
              size="sm"
              onClick={() => setDivision(d)}
            >
              {d}
            </Button>
          ))}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4" /> Global Ratings
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th className="text-left pb-2">Rank</th>
                  <th className="text-left pb-2">Name</th>
                  <th className="text-left pb-2">Rating</th>
                  <th className="text-left pb-2">Division</th>
                  <th className="text-left pb-2">Games</th>
                  <th className="text-left pb-2">W/L</th>
                  <th className="text-right pb-2">Max Rating</th>
                </tr>
              </thead>
              <tbody>
                {(ratings?.users || []).map((u: any, idx: number) => (
                  <tr key={u.userId} className="border-b hover:bg-muted/50 transition">
                    <td className="py-2">{idx + 1}</td>
                    <td className="py-2 font-medium">{u.name}</td>
                    <td className="py-2 font-bold">{u.rating}</td>
                    <td className="py-2">
                      <Badge variant="secondary" className="text-xs">{u.division}</Badge>
                    </td>
                    <td className="py-2">{u.gamesPlayed}</td>
                    <td className="py-2">{u.gamesWon} / {u.gamesLost}</td>
                    <td className="py-2 text-right">{u.maxRating}</td>
                  </tr>
                ))}
                {(ratings?.users || []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-4 text-center text-muted-foreground">No ratings yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
        <CardFooter className="flex items-center gap-4">
          <span className="text-xs text-muted-foreground">Total rated users: {ratings?.total || 0}</span>
          <div className="flex gap-2 text-xs text-muted-foreground">
            <span>Beginner: &lt;1400</span>
            <span>Intermediate: 1400-1599</span>
            <span>Advanced: 1600-1899</span>
            <span>Expert: 1900-2199</span>
            <span>Master: 2200-2499</span>
            <span>Grandmaster: 2500+</span>
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}

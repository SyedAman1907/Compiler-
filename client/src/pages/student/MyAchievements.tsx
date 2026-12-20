"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Trophy, Mail, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function MyAchievements() {
  const { data, isLoading } = useQuery({
    queryKey: ["my-achievements"],
    queryFn: async () => {
      const res = await api.get("/achievements/my");
      return res.data.data || [];
    },
  });

  const allBadges = [
    { name: "First Accepted Solution", type: "FIRST_ACCEPTED", desc: "Solve your first problem." },
    { name: "Seven-Day Coding Streak", type: "SEVEN_DAY_STREAK", desc: "Code for 7 consecutive days." },
    { name: "Problem Solver", type: "PROBLEM_SOLVER", desc: "Solve 25 problems." },
    { name: "Algorithm Master", type: "ALGORITHM_MASTER", desc: "Master algorithmic problems." },
    { name: "Contest Champion", type: "CONTEST_CHAMPION", desc: "Win a contest." },
    { name: "Contest Organizer", type: "CONTEST_ORGANIZER", desc: "Organize a contest." },
    { name: "Technical Leader", type: "TECHNICAL_LEADER", desc: "Lead a technical event." },
    { name: "RGMCSE Elite Coder", type: "RGMCSE_ELITE_CODER", desc: "Reach elite coder status." },
  ];

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  const earnedIds = new Set((data || []).map((a: any) => a.achievementId));

  return (
    <div className="p-6">
      <div className="flex items-center gap-2 mb-6">
        <Trophy className="h-5 w-5" />
        <h2 className="text-xl font-semibold">My Achievements</h2>
      </div>
      <div className="grid md:grid-cols-4 gap-4">
        {allBadges.map((b) => {
          const earned = earnedIds.has(b.type);
          return (
            <Card key={b.type} className={cn("p-4", earned ? "border-dark-espresso bg-secondary/5" : "border-border")}>
              <div className="h-12 w-12 rounded-lg flex items-center justify-center mx-auto mb-3">
                <Trophy className="h-6 w-6" />
              </div>
              <h3 className="text-sm font-medium">{b.name}</h3>
              <p className="text-xs text-muted-foreground">{b.desc}</p>
              <Badge variant={earned ? "default" : "outline"} size="sm" className="mt-2">
                {earned ? "Earned" : "Locked"}
              </Badge>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { getSocket, connectSocket, disconnectSocket } from "@/services/socket";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Clock, Play, Terminal, Users, Trophy, Loader2, Timer, Link as LinkIcon } from "lucide-react";
import io from "socket.io-client";

export function LiveContestWorkspace() {
  const { contestId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [timer, setTimer] = useState<{ startsIn: number; endsIn: number; isLive: boolean }>({ startsIn: 0, endsIn: 0, isLive: false });
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const socketRef = useRef<any>(null);

  const { data: contest } = useQuery({
    queryKey: ["contest", contestId],
    queryFn: async () => {
      const res = await api.get(`/contests/${contestId}`);
      return res.data.data;
    },
    enabled: !!contestId,
  });

  useEffect(() => {
    const token = localStorage.getItem("cynex-auth");
    let parsedToken = "";
    try { parsedToken = JSON.parse(token || "{}").token || ""; } catch {}
    const socket = connectSocket(parsedToken);
    socketRef.current = socket;
    socket.on("connect", () => {
      socket.emit("join:contest", contestId);
      socket.emit("join:leaderboard", contestId);
    });
    socket.on("leaderboard:update", (data: any) => {
      fetchLeaderboard();
    });
    return () => {
      socket.disconnect();
    };
  }, [contestId]);

  const fetchLeaderboard = async () => {
    if (!contestId) return;
    try {
      const res = await api.get(`/leaderboard/contest/${contestId}`);
      setLeaderboard(res.data.data.data || []);
    } catch {}
  };

  useEffect(() => {
    fetchLeaderboard();
    const iv = setInterval(() => {
      if (contest?.contestStartAt && contest?.contestEndAt) {
        const now = Date.now();
        const start = new Date(contest.contestStartAt).getTime();
        const end = new Date(contest.contestEndAt).getTime();
        setTimer({
          startsIn: Math.max(0, Math.floor((start - now) / 1000)),
          endsIn: Math.max(0, Math.floor((end - now) / 1000)),
          isLive: now >= start && now <= end,
        });
      }
    }, 1000);
    return () => clearInterval(iv);
  }, [contest]);

  const formatTime = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return [h, m, s].map(v => v.toString().padStart(2, "0")).join(":");
  };

  if (!contest) return <div className="p-6 text-center text-muted-foreground">Contest not found.</div>;

  return (
    <div className="p-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div>
            <CardTitle>{contest.title}</CardTitle>
            <CardDescription>{contest.organizerClub?.name || ""} • Lead: {contest.contestLead?.fullName || "—"}</CardDescription>
          </div>
          <Badge variant={timer.isLive ? "default" : "secondary"}>
            {timer.isLive ? "LIVE" : timer.startsIn > 0 ? "UPCOMING" : "ENDED"}
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-4 gap-4 mb-6">
            <div className="p-4 rounded-lg bg-muted text-center">
              <div className="text-xs text-muted-foreground">Time Left</div>
              <div className="font-mono font-bold text-xl">{timer.isLive ? formatTime(timer.endsIn) : formatTime(timer.startsIn)}</div>
            </div>
            <div className="p-4 rounded-lg bg-muted text-center">
              <div className="text-xs text-muted-foreground">Duration</div>
              <div className="font-bold">{contest.durationMinutes} min</div>
            </div>
            <div className="p-4 rounded-lg bg-muted text-center">
              <div className="text-xs text-muted-foreground">Participants</div>
              <div className="font-bold">{contest._count?.registrations || 0}</div>
            </div>
            <div className="p-4 rounded-lg bg-muted text-center">
              <div className="text-xs text-muted-foreground">Problems</div>
              <div className="font-bold">{contest._count?.problems || 0}</div>
            </div>
          </div>
          <Separator />
          <div className="flex flex-col lg:flex-row gap-6">
            <div className="flex-1 lg:w-1/3">
              <h3 className="font-semibold mb-3">Problems</h3>
              <p className="text-sm text-muted-foreground">Solve problems in the online compiler.</p>
              <Button className="w-full" asChild disabled={!timer.isLive}>
                <Link
                  to={`/contests/${contestId}/compiler`}
                  onClick={(e) => {
                    const el = document.documentElement;
                    const req = el.requestFullscreen || (el as any).webkitRequestFullscreen || (el as any).msRequestFullscreen;
                    if (req) {
                      void req.call(el).catch(() => {});
                    }
                  }}
                >
                  Open Compiler
                </Link>
              </Button>
            </div>
            <div className="flex-1 lg:w-2/3 border-l border-border pl-6">
              <h3 className="font-semibold mb-3">Live Leaderboard</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-muted-foreground">
                      <th className="text-left pb-2">Rank</th>
                      <th className="text-left pb-2">Name</th>
                      <th className="text-left pb-2">Score</th>
                      <th className="text-right pb-2">Solved</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaderboard.slice(0, 10).map((e, i) => (
                      <tr key={e.userId} className="border-b">
                        <td className="py-2">{e.rank || i + 1}</td>
                        <td className="py-2 font-medium">{e.name}</td>
                        <td className="py-2 text-right">{e.totalScore}</td>
                        <td className="py-2 text-right">{e.problemsSolved}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

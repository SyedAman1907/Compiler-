"use client";

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { io, Socket } from "socket.io-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CardFooter } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";
import { Clock, RefreshCw, Users, Zap, ShieldAlert } from "lucide-react";

const BATTLE_TYPES = [
  { value: "DUEL_1V1", label: "1v1 Duel" },
  { value: "MULTIPLAYER", label: "Multiplayer" },
  { value: "TEAM", label: "Team" },
] as const;

export function BattleMatchmaking() {
  const { user, token } = useAuthStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [queued, setQueued] = useState(false);
  const [queueData, setQueueData] = useState<any>(null);
  const [battleType, setBattleType] = useState<"DUEL_1V1" | "MULTIPLAYER" | "TEAM">("DUEL_1V1");
  const [minElo, setMinElo] = useState<number | undefined>(undefined);
  const [maxElo, setMaxElo] = useState<number | undefined>(undefined);

  const { data: rating } = useQuery({
    queryKey: ["user-rating", user?.id],
    queryFn: async () => {
      const res = await api.get(`/battles/${user?.id}/rating-history?limit=1`);
      return res.data.data;
    },
    enabled: Boolean(user),
    retry: false,
  });

  const currentRating =
    rating?.currentRating ||
    rating?.rating ||
    rating?.users?.[0]?.rating ||
    rating?.history?.[0]?.newRating ||
    1000;

  // While queued, look for a battle we have been placed into and open its lobby.
  const { data: myBattles } = useQuery({
    queryKey: ["active-battles", "matchmaking"],
    queryFn: async () => {
      const res = await api.get("/battles/active");
      const payload = res.data?.data;
      return Array.isArray(payload) ? payload : payload?.battles || [];
    },
    enabled: Boolean(user) && queued,
    refetchInterval: queued ? 3000 : false,
  });

  useEffect(() => {
    if (!queued || !Array.isArray(myBattles) || myBattles.length === 0) return;
    const match = myBattles.find((b: any) => b.status === "WAITING" || b.status === "STARTED");
    if (match) {
      toast.success("Match found!");
      setQueued(false);
      setQueueData(null);
      navigate(`/student/battles/${match.id}`);
    }
  }, [queued, myBattles, navigate]);

  const createQueue = useMutation({
    mutationFn: async () => {
      const res = await api.post("/battles/matchmaking", {
        battleType,
        minElo: minElo || undefined,
        maxElo: maxElo || undefined,
      });
      return res.data.data;
    },
    onSuccess: (data) => {
      setQueued(true);
      setQueueData(data);
      queryClient.invalidateQueries({ queryKey: ["user-rating", user?.id] });
      toast.success("Entered matchmaking queue");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to join queue"),
  });

  const cancelQueue = useMutation({
    mutationFn: async () => {
      await api.post("/battles/matchmaking/cancel");
    },
    onSuccess: () => {
      setQueued(false);
      setQueueData(null);
      toast.success("Left matchmaking queue");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to cancel"),
  });

  useEffect(() => {
    if (!user || socket) return;
    const s = io(import.meta.env.VITE_SOCKET_URL || "/", {
      auth: { token },
      transports: ["websocket", "polling"],
    });
    s.on("connect", () => setSocket(s));
    s.on("disconnect", () => setSocket(null));
    s.on("battle:matched", (data: any) => {
      toast.success(`Match found! Opponent: ${data.opponentName || "Unknown"}`);
      setQueued(false);
      setQueueData(null);
      queryClient.invalidateQueries({ queryKey: ["battles"] });
    });
    s.on("battle:invitation", (data: any) => {
      if (window.confirm(`Battle invitation from ${data.fromUserName}. Accept?`)) {
        s.emit("battle:invitation:respond", {
          battleId: data.battleId,
          fromUserId: data.fromUserId,
          accepted: true,
          roomCode: data.roomCode,
        });
      }
    });
    return () => { s.disconnect(); };
  }, [user, token]);

  if (!user) return <div className="p-4">Authentication required</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Skill-Based Matchmaking</h1>
          <p className="text-muted-foreground">
            Find an opponent with similar Elo rating for a competitive battle
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 bg-muted p-2 rounded-lg">
            <Zap className="h-4 w-4 text-[#FF6D24]" />
            <span className="text-sm font-medium">
              Rating: {currentRating}
            </span>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Matchmaking Settings</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <label className="text-sm font-medium">Battle Type</label>
            <Select value={battleType} onValueChange={(v) => setBattleType(v as any)}>
              <SelectTrigger className="w-[200px]">
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                {BATTLE_TYPES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Min Elo</label>
              <input
                type="number"
                value={minElo || ""}
                onChange={(e) => setMinElo(e.target.value ? parseInt(e.target.value) : undefined)}
                className="input input-bordered w-full"
                placeholder="Any"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Max Elo</label>
              <input
                type="number"
                value={maxElo || ""}
                onChange={(e) => setMaxElo(e.target.value ? parseInt(e.target.value) : undefined)}
                className="input input-bordered w-full"
                placeholder="Any"
              />
            </div>
          </div>
        </CardContent>
        <CardFooter className="flex justify-end">
          <Button
            onClick={() => (queued ? cancelQueue.mutate() : createQueue.mutate())}
            disabled={createQueue.isPending || cancelQueue.isPending}
            className={`w-full bg-${queued ? "red-600" : "dark-espresso"} text-white hover:opacity-90 disabled:opacity-50`}
          >
            {queued ? (
              <>
                <RefreshCw className="h-3 w-3 mr-1 animate-spin" /> Leave Queue
              </>
            ) : (
              <>
                <Zap className="h-3 w-3 mr-1" /> Find Match
              </>
            )}
          </Button>
        </CardFooter>
      </Card>

      {queued && queueData && (
        <Card className="border-[#FF6D24] bg-[#FF6D24]/10">
          <CardHeader>
            <CardTitle className="text-sm text-[#FF6D24]">Searching for Opponent</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-4 py-8">
            <div className="flex flex-col items-center gap-2">
              <div className="relative">
                <div className="absolute inset-0 border-2 border-[#FF6D24]/30 rounded-full animate-ping"></div>
                <Clock className="h-8 w-8 text-[#FF6D24]" />
              </div>
              <p className="text-sm font-medium">Waiting for a compatible opponent...</p>
              <p className="text-xs text-muted-foreground">
                Your rating: {currentRating} • Type: {battleType}
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              Tolerance widens the longer you wait. You will be notified when a match is found.
            </p>
          </CardContent>
          <CardFooter>
            <Button
              onClick={() => cancelQueue.mutate()}
              className="w-full bg-red-600 text-white hover:bg-red-700"
            >
              <ShieldAlert className="h-3 w-3 mr-1" /> Cancel Matchmaking
            </Button>
          </CardFooter>
        </Card>
      )}

      <div className="grid md:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">How Matchmaking Works</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="text-sm text-muted-foreground space-y-2 list-disc list-inside">
              <li>Players are matched based on Elo rating proximity</li>
              <li>Match tolerance widens the longer you wait</li>
              <li>1v1 duels pair two players; team battles match groups</li>
              <li>Rating changes are calculated server-side using Elo</li>
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Battle Rules</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="text-sm text-muted-foreground space-y-2 list-disc list-inside">
              <li>Both players receive the same problem conditions</li>
              <li>Server-controlled countdown starts when both are ready</li>
              <li>Submissions are evaluated in real-time</li>
              <li>Winner determined by score, then submission time</li>
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

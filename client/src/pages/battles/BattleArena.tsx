"use client";

import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import {
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Users,
  Trophy,
  Clock,
  Zap,
} from "lucide-react";
import { io, Socket } from "socket.io-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";

const BATTLE_TYPES = [
  { value: "DUEL_1V1", label: "1v1 Duel" },
  { value: "MULTIPLAYER", label: "Multiplayer" },
  { value: "TEAM", label: "Team" },
  { value: "DEBUGGING", label: "Debugging" },
  { value: "OPTIMIZATION", label: "Optimization" },
  { value: "BLIND", label: "Blind Coding" },
  { value: "REVERSE", label: "Reverse Coding" },
  { value: "GOLF", label: "Code Golf" },
  { value: "SQL", label: "SQL Arena" },
  { value: "SYSTEM_DESIGN", label: "System Design" },
] as const;

export function BattleArena() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [creating, setCreating] = useState(false);
  const [formData, setFormData] = useState<{
    title: string;
    type: (typeof BATTLE_TYPES)[number]["value"];
    problemId: string;
    timeLimitMinutes: number;
    isPrivate: boolean;
  }>({
    title: "",
    type: "DUEL_1V1",
    problemId: "",
    timeLimitMinutes: 30,
    isPrivate: false,
  });

  const { data: battles, isLoading } = useQuery({
    queryKey: ["battles"],
    queryFn: async () => {
      const res = await api.get("/battles");
      return res.data.data;
    },
    enabled: Boolean(user),
  });

  const createBattle = useMutation({
    mutationFn: async () => {
      const res = await api.post("/battles", formData);
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["battles"] });
      setCreating(false);
      setFormData({ title: "", type: "DUEL_1V1", problemId: "", timeLimitMinutes: 30, isPrivate: false });
      toast.success("Battle created");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to create battle"),
  });

  useEffect(() => {
    if (!user || socket) return;
    const s = io(import.meta.env.VITE_SOCKET_URL || "/", {
      auth: { token: localStorage.getItem("cynex-auth") },
      transports: ["websocket", "polling"],
    });
    s.on("connect", () => setSocket(s));
    s.on("disconnect", () => setSocket(null));
    return () => { s.disconnect(); };
  }, [user]);

  const joinBattle = async (battleId: string) => {
    try {
      await api.post("/battles/join", { battleId });
      toast.success("Joined battle");
      queryClient.invalidateQueries({ queryKey: ["battles"] });
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to join battle");
    }
  };

  if (!user) return <div className="p-4">Authentication required</div>;
  if (isLoading) return <div className="p-4">Loading battles...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Battle Arena</h1>
          <p className="text-muted-foreground">Real-time competitive coding battles</p>
        </div>
        <Button onClick={() => setCreating(!creating)} disabled={!user}>
          {creating ? "Cancel" : "Create Battle"}
          <Plus className="ml-2 h-4 w-4" />
        </Button>
      </div>

      {creating && (
        <Card className="max-w-lg">
          <CardHeader>
            <CardTitle>Create Battle</CardTitle>
            <CardDescription>Set up a new competitive coding battle</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Title</label>
              <Input
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                placeholder="e.g. Midweek Duel"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Battle Type</label>
              <div className="flex gap-2">
                {BATTLE_TYPES.map((t) => (
                  <Button
                    key={t.value}
                    variant={formData.type === t.value ? "default" : "outline"}
                    size="sm"
                    onClick={() => setFormData({ ...formData, type: t.value })}
                  >
                    {t.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Problem ID</label>
                <Input
                  value={formData.problemId}
                  onChange={(e) => setFormData({ ...formData, problemId: e.target.value })}
                  placeholder="Optional problem ID"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Time Limit (min)</label>
                <Input
                  type="number"
                  value={formData.timeLimitMinutes}
                  onChange={(e) => setFormData({ ...formData, timeLimitMinutes: parseInt(e.target.value) || 30 })}
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="isPrivate"
                type="checkbox"
                checked={formData.isPrivate}
                onChange={(e) => setFormData({ ...formData, isPrivate: e.target.checked })}
              />
              <label htmlFor="isPrivate" className="text-sm">Private (invitation only)</label>
            </div>
          </CardContent>
          <CardFooter>
            <Button variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
            <Button onClick={() => createBattle.mutate()} disabled={createBattle.isPending || !formData.title}>
              {createBattle.isPending ? "Creating..." : "Create Battle"}
            </Button>
          </CardFooter>
        </Card>
      )}

      <div className="grid md:grid-cols-3 gap-4">
        {battles?.map((battle: any) => (
          <Card key={battle.id}>
            <CardHeader className="flex flex-row items-center justify-between py-2">
              <CardTitle className="text-sm font-semibold">{battle.title}</CardTitle>
              <Badge variant={battle.status === "STARTED" ? "destructive" : battle.status === "COMPLETED" ? "secondary" : "default"}>
                {battle.status}
              </Badge>
            </CardHeader>
            <CardDescription>{battle.description || "No description"}</CardDescription>
            <CardFooter>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  <Users className="mr-1 h-3 w-3" /> {battle._count?.participants || 0}/{battle.maxParticipants}
                </span>
                <span>
                  <Clock className="mr-1 h-3 w-3" /> {battle.timeLimitMinutes} min
                </span>
              </div>
              <div className="flex gap-2">
                {battle.status === "WAITING" && (
                  <Button size="sm" onClick={() => joinBattle(battle.id)} disabled={battle.creatorId === user.id}>
                    Join
                  </Button>
                )}
                {battle.creatorId === user.id && (
                  <Button size="sm" variant="outline" onClick={() => {}}>
                    Start
                  </Button>
                )}
              </div>
            </CardFooter>
          </Card>
        ))}
      </div>

      <div className="border rounded-lg p-4 bg-muted/50">
        <h3 className="text-sm font-semibold mb-2">How it works</h3>
        <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
          <li>Create or join a battle. Skill-based matchmaking pairs you with similar ratings.</li>
          <li>Solve problems faster and more accurately than your opponent.</li>
          <li>Rating changes are calculated server-side using Elo after each battle.</li>
          <li>AI assistance is disabled during competitive battles.</li>
        </ul>
      </div>
    </div>
  );
}

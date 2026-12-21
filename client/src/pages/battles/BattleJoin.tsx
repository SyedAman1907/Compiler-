"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/services/api";
import { toast } from "sonner";
import { KeyRound, ShieldCheck } from "lucide-react";

export function BattleJoin() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [invitationCode, setInvitationCode] = useState("");
  const [preferredTeam, setPreferredTeam] = useState<"AUTO" | "A" | "B">("AUTO");

  const joinBattle = useMutation({
    mutationFn: async () => {
      const payload: any = { invitationCode: invitationCode.trim().toUpperCase() };
      if (preferredTeam !== "AUTO") payload.preferredTeam = preferredTeam;
      const res = await api.post("/battles/join-by-code", payload);
      return res.data.data;
    },
    onSuccess: (data: any) => {
      void queryClient.invalidateQueries({ queryKey: ["battles"] });
      toast.success(`Joined Team ${data?.team === "B" ? "Bravo" : "Alpha"}!`);
      if (data?.battleId) {
        navigate(`/student/battles/${data.battleId}`);
      } else {
        navigate(`/student/battles/active`);
      }
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Failed to join battle");
    },
  });

  return (
    <div className="max-w-xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-foreground">Join Coding Battle</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Enter the shared battle invitation code for 1v1, 2v2, 3v3, or 4v4 lobbies.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-card p-5 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="join-code" className="text-xs font-semibold">
            Battle Invitation Code
          </Label>
          <div className="relative">
            <KeyRound className="h-4 w-4 text-muted-foreground absolute left-3 top-3" />
            <Input
              id="join-code"
              value={invitationCode}
              onChange={(e) => setInvitationCode(e.target.value.toUpperCase())}
              placeholder="BTL-XXXXXX"
              className="pl-9 h-11 font-mono uppercase tracking-wider"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs font-semibold">Preferred Team</Label>
          <div className="grid grid-cols-3 gap-2">
            {([
              { key: "AUTO", label: "Auto (Open Slot)" },
              { key: "A", label: "Team Alpha" },
              { key: "B", label: "Team Bravo" },
            ] as const).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPreferredTeam(opt.key)}
                className={`h-10 rounded-md border text-xs font-medium transition-colors ${
                  preferredTeam === opt.key
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-secondary/60"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <Button
          type="button"
          variant="orange"
          className="w-full h-11 text-sm font-semibold"
          disabled={joinBattle.isPending || invitationCode.trim().length < 4}
          onClick={() => joinBattle.mutate()}
        >
          {joinBattle.isPending ? "Joining Lobby..." : "Join Battle Lobby"}
        </Button>

        <div className="rounded-md border border-border bg-secondary/40 p-3 text-xs text-muted-foreground flex items-start gap-2">
          <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <span>
            Both teammates and opponents join using the same shared code. Capacity is enforced on the server.
          </span>
        </div>
      </div>
    </div>
  );
}

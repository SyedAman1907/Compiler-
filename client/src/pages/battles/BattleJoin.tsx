"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/services/api";
import { toast } from "sonner";
import { Users, Key, ShieldCheck } from "lucide-react";

export function BattleJoin() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [invitationCode, setInvitationCode] = useState("");
  const [joining, setJoining] = useState(false);

  const joinTeam = useMutation({
    mutationFn: async () => {
      const res = await api.post("/battles/join-team", { invitationCode });
      return res.data.data;
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["battles"] });
      setJoining(false);
      toast.success("Joined team successfully");
      if (data?.battleId) {
        navigate(`/student/battles/${data.battleId}`);
      } else {
        navigate(`/student/battles/active`);
      }
    },
    onError: (err: any) => {
      setJoining(false);
      toast.error(err?.response?.data?.error || "Failed to join team");
    },
  });

  return (
    <PageShell title="Join Team" subtitle="Enter team invitation code to join a battle">
      <div className="max-w-lg mx-auto">
        <Card>
          <CardHeader>
            <CardTitle>Join Team</CardTitle>
            <CardDescription>
              Ask your team captain for the invitation code and enter it here.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Team Invitation Code</Label>
              <div className="flex gap-2">
                <Input
                  value={invitationCode}
                  onChange={(e) => setInvitationCode(e.target.value.toUpperCase())}
                  placeholder="ABC-1234"
                  className="flex-1 uppercase"
                />
                <Button
                  onClick={() => {
                    setJoining(true);
                    void joinTeam.mutate();
                  }}
                  disabled={joining || invitationCode.length < 3}
                >
                  {joining ? "Joining..." : "Join Team"}
                </Button>
              </div>
            </div>

            <div className="bg-blue-50 border border-blue-100 rounded-lg p-3">
              <ShieldCheck className="h-4 w-4 text-blue-600 mr-2" />
              <span className="text-sm text-blue-800">
                Team codes are case-insensitive and expire after the battle starts.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}

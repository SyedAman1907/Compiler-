"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { User, Trophy, Code, BarChart3, Activity, Award, Github, Settings, Shield, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";

export function Profile() {
  const { user } = useAuthStore();
  const [privacy, setPrivacy] = useState<"public" | "private">("public");

  const { data: profile, isLoading } = useQuery({
    queryKey: ["profile"],
    queryFn: async () => {
      const res = await api.get("/users/me");
      return res.data.data;
    },
    enabled: Boolean(user),
  });

  if (!user) return <div className="p-4">Authentication required</div>;
  if (isLoading) return <div className="p-4">Loading profile...</div>;

  const p = profile || user;

  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <div className="flex flex-col items-center lg:items-start gap-4">
          <div className="h-24 w-24 rounded-full bg-dark-espresso flex items-center justify-center text-white text-2xl font-bold">
            {(p.fullName || "U").charAt(0).toUpperCase()}
          </div>
          <h2 className="text-xl font-bold">{p.fullName}</h2>
          <p className="text-muted-foreground">{p.email}</p>
          {p.registrationNumber && <p className="text-xs text-muted-foreground">{p.registrationNumber}</p>}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setPrivacy(privacy === "public" ? "private" : "public")}>
              {privacy === "public" ? "Make Private" : "Make Public"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => {}}>
              <Github className="h-3 w-3 mr-1" /> GitHub
            </Button>
          </div>
        </div>

        <div className="flex-1 space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">Rating</p>
                    <p className="text-2xl font-bold">1200</p>
                  </div>
                  <Trophy className="h-6 w-6 text-muted-foreground" />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">Problems Solved</p>
                    <p className="text-2xl font-bold">0</p>
                  </div>
                  <Code className="h-6 w-6 text-muted-foreground" />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">Contests</p>
                    <p className="text-2xl font-bold">0</p>
                  </div>
                  <Clock className="h-6 w-6 text-muted-foreground" />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">Badges</p>
                    <p className="text-2xl font-bold">0</p>
                  </div>
                  <Award className="h-6 w-6 text-muted-foreground" />
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4" /> Skill Analytics
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">Topic-wise skill breakdown coming from your solved problems.</p>
              <div className="mt-4 space-y-2">
                {["DSA", "Algorithms", "Database", "OS", "Networks", "OOP", "System Design"].map((t) => (
                  <div key={t} className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{t}</span>
                    <div className="w-full h-2 bg-muted rounded overflow-hidden ml-4">
                      <div className="h-full bg-dark-espresso" style={{ width: "0%" }} />
                    </div>
                    <span className="text-xs font-mono">0%</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Activity className="h-4 w-4" /> Activity Heatmap
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">Coding activity over the past year.</p>
              <div className="mt-4 grid grid-cols-7 gap-1">
                {[...Array(52)].map((_, i) => (
                  <div key={i} className="h-4 w-2 rounded bg-border" />
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-4 w-4" /> Privacy Settings
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Control who can view your profile and achievements.
              </p>
              <Button variant="outline" onClick={() => setPrivacy(privacy === "public" ? "private" : "public")}>
                Profile is currently {privacy}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Award className="h-4 w-4" /> Resume-Ready Export
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Export your verified achievements for resumes and applications.
          </p>
          <Button onClick={() => toast.info("Export coming soon")}>Export Achievements (PDF)</Button>
        </CardContent>
      </Card>
    </div>
  );
}

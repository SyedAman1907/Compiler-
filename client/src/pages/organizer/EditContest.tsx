"use client";

import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, Clock, Users, Save } from "lucide-react";
import { Link } from "react-router-dom";

export function EditContest() {
  const { contestId } = useParams();
  const { data, isLoading } = useQuery({
    queryKey: ["contest", contestId],
    queryFn: async () => {
      const res = await api.get(`/contests/${contestId}`);
      return res.data.data;
    },
    enabled: !!contestId,
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (!data) return <div className="p-6 text-center text-muted-foreground">Contest not found.</div>;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <Link to="/organizer/dashboard" className="text-sm text-muted-foreground hover:text-dark-espresso">← Back</Link>
          <h2 className="text-xl font-semibold mt-1">Edit Contest</h2>
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{data.title}</CardTitle>
          <CardDescription>Status: {data.status.replace(/_/g, " ").toLowerCase()}</CardDescription>
        </CardHeader>
        <CardContent className="grid md:grid-cols-3 gap-4">
          <div className="col-span-3 space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Description</span>
              <p className="text-sm">{data.description || "—"}</p>
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Starts</div>
            <div className="font-medium">{data.contestStartAt ? new Date(data.contestStartAt).toLocaleString() : "—"}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Ends</div>
            <div className="font-medium">{data.contestEndAt ? new Date(data.contestEndAt).toLocaleString() : "—"}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Duration</div>
            <div className="font-medium">{data.durationMinutes} min</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Registrations</div>
            <div className="font-medium">{data._count?.registrations || 0}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Problems</div>
            <div className="font-medium">{data._count?.problems || 0}</div>
          </div>
        </CardContent>
        <CardFooter className="flex gap-3">
          <Button variant="outline" asChild>
            <Link to={`/organizer/contests/${contestId}/problems`}>Manage Problems</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to={`/organizer/contests/${contestId}/registrations`}>Registrations</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to={`/organizer/contests/${contestId}/monitor`}>Monitor</Link>
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}

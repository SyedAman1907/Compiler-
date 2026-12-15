"use client";

import { useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Mail, Loader2, FileText } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

const schema = z.object({
  title: z.string().min(3),
  objective: z.string().min(10),
  expectedParticipants: z.number().min(1),
  reason: z.string().min(10),
});

export function ApplyLead() {
  const [loading, setLoading] = useState(false);
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { title: "", objective: "", expectedParticipants: 50, reason: "" },
  });

  async function onSubmit(v: z.infer<typeof schema>) {
    setLoading(true);
    try {
      await api.post("/proposals", v);
      toast.success("Contest proposal submitted for review.");
      form.reset();
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Proposal failed");
    } finally { setLoading(false); }
  }

  return (
    <div className="p-6">
      <Card>
        <CardHeader>
          <CardTitle>Apply to Organize a Contest</CardTitle>
          <CardDescription>Propose a coding contest. Once approved, you can become the contest lead.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="title">Proposed Contest Name</Label>
              <Input id="title" placeholder="Inter-College Coding Challenge 2025" {...form.register("title")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="objective">Contest Objective</Label>
              <Input id="objective" placeholder="What is the goal of this contest?" {...form.register("objective")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="expectedParticipants">Expected Participants</Label>
              <Input id="expectedParticipants" type="number" {...form.register("expectedParticipants")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reason">Reason for Organizing</Label>
              <Input id="reason" {...form.register("reason")} />
            </div>
            <div className="text-xs text-muted-foreground">
              Include expected schedule, problem topics, and any other details in the reason field.
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Submit Proposal
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

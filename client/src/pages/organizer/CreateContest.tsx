"use client";

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Plus, Clock, Users, Trophy } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";
import { cn } from "@/lib/utils";

const schema = z.object({
  title: z.string().min(3),
  slug: z.string().min(3),
  description: z.string().min(10),
  organizerClubId: z.string().optional(),
  contestLeadId: z.string().min(1),
  type: z.enum(["INDIVIDUAL", "TEAM"]),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]),
  registrationStartAt: z.string().datetime(),
  registrationEndAt: z.string().datetime(),
  contestStartAt: z.string().datetime(),
  contestEndAt: z.string().datetime(),
  durationMinutes: z.number().positive(),
  maxParticipants: z.number().positive().optional(),
  submissionLimitPerProblem: z.number().positive().optional(),
  wrongSubmissionPenalty: z.number().nonnegative().optional(),
});

export function CreateContest() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: "", slug: "", description: "", contestLeadId: "", type: "INDIVIDUAL",
      difficulty: "MEDIUM", registrationStartAt: "", registrationEndAt: "",
      contestStartAt: "", contestEndAt: "", durationMinutes: 60,
      submissionLimitPerProblem: 50, wrongSubmissionPenalty: 0,
    },
  });

  const next = () => setStep((s) => (s < 5 ? s + 1 : s));
  const prev = () => setStep((s) => (s > 1 ? s - 1 : s));

  async function onSubmit(v: z.infer<typeof schema>) {
    setLoading(true);
    try {
      await api.post("/contests", v);
      toast.success("Contest created as draft.");
      navigate("/organizer/dashboard");
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Failed to create contest");
    } finally { setLoading(false); }
  }

  return (
    <div className="p-6">
      <Card>
        <CardHeader>
          <CardTitle>Create Contest</CardTitle>
          <CardDescription>Multi-step contest creation wizard — Step {step} of 5</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex justify-between mb-6">
            {[1, 2, 3, 4, 5].map((s) => (
              <div key={s} className="flex flex-col items-center gap-1">
                <div className={cn("w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium", step === s ? "bg-dark-espresso text-white" : "bg-muted text-muted-foreground")}>
                  {s}
                </div>
              </div>
            ))}
          </div>

          {step === 1 && (
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="title">Contest Name</Label>
                <Input id="title" placeholder="Inter-College Coding Challenge" {...form.register("title")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="slug">Slug (URL)</Label>
                <Input id="slug" placeholder="inter-college-coding-challenge" {...form.register("slug")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="description">Description</Label>
                <Input id="description" placeholder="Describe the contest..." {...form.register("description")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="contestLeadId">Contest Lead ID</Label>
                <Input id="contestLeadId" placeholder="User ID of contest lead" {...form.register("contestLeadId")} />
              </div>
              <div className="space-y-2">
                <Label>Contest Type</Label>
                <Select value={form.getValues("type")} onValueChange={(v) => form.setValue("type", v as any)}>
                  <SelectTrigger>
                    <SelectValue placeholder={form.getValues("type")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INDIVIDUAL">Individual</SelectItem>
                    <SelectItem value="TEAM">Team</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Difficulty</Label>
                <Select value={form.getValues("difficulty")} onValueChange={(v) => form.setValue("difficulty", v as any)}>
                  <SelectTrigger>
                    <SelectValue placeholder={form.getValues("difficulty")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EASY">Easy</SelectItem>
                    <SelectItem value="MEDIUM">Medium</SelectItem>
                    <SelectItem value="HARD">Hard</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex justify-between pt-4">
                <Button type="button" variant="outline" onClick={() => navigate("/organizer/dashboard")}>Cancel</Button>
                <Button type="submit" disabled={loading}>
                  {loading ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Next <Plus className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </form>
          )}
          {step === 2 && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="registrationStartAt">Registration Start</Label>
                <Input id="registrationStartAt" type="datetime-local" {...form.register("registrationStartAt")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="registrationEndAt">Registration End</Label>
                <Input id="registrationEndAt" type="datetime-local" {...form.register("registrationEndAt")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="contestStartAt">Contest Start</Label>
                <Input id="contestStartAt" type="datetime-local" {...form.register("contestStartAt")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="contestEndAt">Contest End</Label>
                <Input id="contestEndAt" type="datetime-local" {...form.register("contestEndAt")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="durationMinutes">Duration (minutes)</Label>
                <Input id="durationMinutes" type="number" {...form.register("durationMinutes")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="maxParticipants">Max Participants</Label>
                <Input id="maxParticipants" type="number" {...form.register("maxParticipants")} />
              </div>
              <div className="flex justify-between pt-4">
                <Button type="button" variant="outline" onClick={prev}>Back</Button>
                <Button type="button" onClick={next}>Next</Button>
              </div>
            </div>
          )}
          {step === 3 && (
            <div className="space-y-4">
              <p className="text-muted-foreground">Add problems to the contest.</p>
              <Button className="w-full" onClick={next}>Next: Rules</Button>
              <Button type="button" variant="outline" onClick={prev}>Back</Button>
            </div>
          )}
          {step === 4 && (
            <div className="space-y-4">
              <p className="text-muted-foreground">Configure contest rules.</p>
              <Button className="w-full" onClick={next}>Next: Preview</Button>
              <Button type="button" variant="outline" onClick={prev}>Back</Button>
            </div>
          )}
          {step === 5 && (
            <div className="space-y-4">
              <p className="text-muted-foreground">Review and submit for approval.</p>
              <Button className="w-full" disabled={loading}>
                {loading ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Submit for Approval
              </Button>
              <Button type="button" variant="outline" onClick={prev}>Back</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}



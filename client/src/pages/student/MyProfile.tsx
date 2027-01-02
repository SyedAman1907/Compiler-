"use client";

import { useState, useEffect, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Mail, Phone, Loader2, AlertCircle, CheckCircle2, Eye, EyeOff } from "lucide-react";
import { ProfileSkeleton } from "@/components/skeletons/Skeletons";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

const schema = z.object({
  email: z.string().email("Invalid email address"),
  mobileNumber: z.string().min(1, "Mobile number is required"),
});

interface Lab {
  subjectCode: string;
  subjectName: string;
  facultyName: string;
}

interface Profile {
  id: string;
  registrationNumber: string;
  fullName: string;
  email: string | null;
  mobileNumber: string | null;
  dobConfigured: boolean;
  profileCompleted: boolean;
  profileCompletedAt: string | null;
  department: string | null;
  year: number | null;
  semester: number | null;
  section: string | null;
  group: string | null;
  academicYear: string | null;
  batch: string | null;
  laboratories: Lab[];
}

export function MyProfile() {
  const queryClient = useQueryClient();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [codingProfile, setCodingProfile] = useState<any>(null);
  const [lcInput, setLcInput] = useState("");
  const [lcBusy, setLcBusy] = useState(false);
  const [showLcBreakdown, setShowLcBreakdown] = useState(false);

  const loadCodingProfile = useCallback(async () => {
    try {
      const res = await api.get("/portal/student/coding-profile");
      const cp = res.data?.data || null;
      setCodingProfile(cp);
      if (cp?.leetcodeProfileUrl) setLcInput(cp.leetcodeProfileUrl);
    } catch {
      setCodingProfile(null);
    }
  }, []);

  const form = useForm<{ email: string; mobileNumber: string }>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", mobileNumber: "" },
  });

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/student/profile");
      const p = res.data.data;
      setProfile(p);
      form.reset({ email: p.email || "", mobileNumber: p.mobileNumber || "" });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to load profile");
    } finally {
      setLoading(false);
    }
  }, [form]);

  useEffect(() => {
    loadProfile();
    void loadCodingProfile();
  }, [loadProfile, loadCodingProfile]);

  const handleCancel = () => {
    setEditing(false);
    form.reset({
      email: profile?.email || "",
      mobileNumber: profile?.mobileNumber || "",
    });
  };

  const onSubmit = async (values: { email: string; mobileNumber: string }) => {
    setSaving(true);
    try {
      const res = await api.put("/student/profile", values);
      setProfile(res.data.data);
      setEditing(false);
      toast.success("Profile updated");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Update failed");
    } finally {
      setSaving(false);
    }
  };

  if (loading || !profile) {
    return (
      <PageShell title="My Profile" subtitle="Your academic and contact information">
        <ProfileSkeleton />
      </PageShell>
    );
  }

  return (
    <PageShell title="My Profile" subtitle="Your academic and contact information">
      {/* Personal */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-semibold text-dark-espresso">Personal Information</CardTitle>
          {!editing ? (
            <Button size="sm" onClick={() => setEditing(true)}>Edit</Button>
          ) : (
            <Button size="sm" variant="outline" onClick={handleCancel}>Cancel</Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {!editing ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3 p-3 rounded border border-border bg-background">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-xs font-semibold text-dark-espresso">Email Address</p>
                  <p className="text-sm text-muted-foreground">{profile.email || "Not provided"}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 p-3 rounded border border-border bg-background">
                <Phone className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-xs font-semibold text-dark-espresso">Mobile Number</p>
                  <p className="text-sm text-muted-foreground">{profile.mobileNumber || "Not provided"}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 p-3 rounded border border-border bg-background">
                <AlertCircle className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-xs font-semibold text-dark-espresso">Date of Birth Credential</p>
                  <p className="text-sm text-muted-foreground capitalize">
                    {profile.dobConfigured ? "Configured" : "Not configured"}
                  </p>
                </div>
              </div>
              <div className="pt-2 text-xs text-muted-foreground">
                Date of birth is verified against official HOD-imported credentials and cannot be changed here.
              </div>
            </div>
          ) : (
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-muted-foreground" />
                  <Label htmlFor="email" className="sr-only">Email ID</Label>
                </div>
                <Input id="email" type="email" placeholder="you@example.com" {...form.register("email")} />
                {form.formState.errors.email && <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>}
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-muted-foreground" />
                  <Label htmlFor="mobileNumber" className="sr-only">Mobile Number</Label>
                </div>
                <Input id="mobileNumber" placeholder="+91 98765 43210" {...form.register("mobileNumber")} />
                {form.formState.errors.mobileNumber && <p className="text-xs text-destructive">{form.formState.errors.mobileNumber.message}</p>}
              </div>
              <Button type="submit" disabled={saving} className="w-full bg-dark-espresso text-white">
                {saving ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Save Changes
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Academic */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold text-dark-espresso">Academic Information</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3 rounded border border-border bg-background">
              <p className="text-xs font-semibold text-muted-foreground">Student Name</p>
              <p className="text-sm font-medium text-dark-espresso">{profile.fullName}</p>
            </div>
            <div className="p-3 rounded border border-border bg-background">
              <p className="text-xs font-semibold text-muted-foreground">Registration Number</p>
              <p className="text-sm font-medium text-dark-espresso">{profile.registrationNumber}</p>
            </div>
            <div className="p-3 rounded border border-border bg-background">
              <p className="text-xs font-semibold text-muted-foreground">Department</p>
              <p className="text-sm font-medium text-dark-espresso">{profile.department || "—"}</p>
            </div>
            <div className="p-3 rounded border border-border bg-background">
              <p className="text-xs font-semibold text-muted-foreground">Batch</p>
              <p className="text-sm font-medium text-dark-espresso">{profile.batch || "—"}</p>
            </div>
            <div className="p-3 rounded border border-border bg-background">
              <p className="text-xs font-semibold text-muted-foreground">Year</p>
              <p className="text-sm font-medium text-dark-espresso">{profile.year || "—"}</p>
            </div>
            <div className="p-3 rounded border border-border bg-background">
              <p className="text-xs font-semibold text-muted-foreground">Semester</p>
              <p className="text-sm font-medium text-dark-espresso">{profile.semester || "—"}</p>
            </div>
            <div className="p-3 rounded border border-border bg-background">
              <p className="text-xs font-semibold text-muted-foreground">Section</p>
              <p className="text-sm font-medium text-dark-espresso">{profile.section || "—"}</p>
            </div>
            <div className="p-3 rounded border border-border bg-background">
              <p className="text-xs font-semibold text-muted-foreground">Group</p>
              <p className="text-sm font-medium text-dark-espresso">{profile.group || "—"}</p>
            </div>
          </div>
          <div className="pt-2 text-xs text-muted-foreground">
            Academic session: {profile.academicYear || "—"} &bull; All details are read-only and come from official records.
          </div>
        </CardContent>
      </Card>

      {/* Laboratories */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold text-dark-espresso">Assigned Laboratories</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {profile.laboratories.length === 0 ? (
            <p className="text-xs text-muted-foreground">No laboratories assigned.</p>
          ) : (
            <div className="space-y-2">
              {profile.laboratories.map((lab) => (
                <div key={lab.subjectCode} className="flex items-center justify-between p-3 rounded border border-border bg-background">
                  <div>
                    <p className="text-sm font-medium text-dark-espresso">{lab.subjectName}</p>
                    <p className="text-xs text-muted-foreground">{lab.subjectCode}</p>
                  </div>
                  <p className="text-sm text-muted-foreground">Faculty: {lab.facultyName}</p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {profile.profileCompleted && (() => {
        const dt = profile.profileCompletedAt ? new Date(profile.profileCompletedAt) : null;
        const isValidDate = dt && !Number.isNaN(dt.getTime()) && dt.getTime() > Date.UTC(2020, 0, 1);
        return (
          <div className="flex items-center gap-2 p-3 rounded border border-success bg-success/5">
            <CheckCircle2 className="h-4 w-4 text-success" />
            <p className="text-sm text-success/80 font-medium">
              {isValidDate
                ? `Profile completed on ${dt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}`
                : "Profile completed (completion date unavailable)"}
            </p>
          </div>
        );
      })()}

      {/* Coding Profiles (LeetCode) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold text-dark-espresso">Coding Profiles — LeetCode Integration</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              value={lcInput}
              onChange={(e) => setLcInput(e.target.value)}
              placeholder="LeetCode username or https://leetcode.com/u/username/"
              className="flex-1 text-xs"
            />
            <Button
              type="button"
              size="sm"
              disabled={lcBusy}
              onClick={async () => {
                if (!lcInput.trim()) return;
                setLcBusy(true);
                try {
                  const res = await api.post("/portal/student/coding-profile/link", { usernameOrUrl: lcInput });
                  setCodingProfile(res.data?.data);
                  void queryClient.invalidateQueries({ queryKey: ["unified-leaderboard"] });
                  void queryClient.invalidateQueries({ queryKey: ["leetcode-leaderboard"] });
                  void queryClient.invalidateQueries({ queryKey: ["student-dashboard"] });
                  toast.success("LeetCode profile linked and synced");
                } catch (err: any) {
                  toast.error(err?.response?.data?.error || err?.response?.data?.message || "Failed to link LeetCode profile");
                } finally {
                  setLcBusy(false);
                }
              }}
            >
              {lcBusy ? "Linking..." : codingProfile ? "Update Link" : "Link LeetCode"}
            </Button>
            {codingProfile && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={lcBusy}
                  onClick={async () => {
                    setLcBusy(true);
                    try {
                      const res = await api.post("/portal/student/coding-profile/sync");
                      setCodingProfile(res.data?.data);
                      void queryClient.invalidateQueries({ queryKey: ["unified-leaderboard"] });
                      void queryClient.invalidateQueries({ queryKey: ["leetcode-leaderboard"] });
                      void queryClient.invalidateQueries({ queryKey: ["student-dashboard"] });
                      toast.success("LeetCode statistics synchronized");
                    } catch (err: any) {
                      toast.error(err?.response?.data?.error || err?.response?.data?.message || "Sync failed");
                    } finally {
                      setLcBusy(false);
                    }
                  }}
                >
                  Sync Now
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={lcBusy}
                  onClick={async () => {
                    setLcBusy(true);
                    try {
                      await api.delete("/portal/student/coding-profile");
                      setCodingProfile(null);
                      setLcInput("");
                      void queryClient.invalidateQueries({ queryKey: ["unified-leaderboard"] });
                      void queryClient.invalidateQueries({ queryKey: ["leetcode-leaderboard"] });
                      void queryClient.invalidateQueries({ queryKey: ["student-dashboard"] });
                      toast.success("LeetCode profile unlinked");
                    } catch {
                      toast.error("Failed to unlink profile");
                    } finally {
                      setLcBusy(false);
                    }
                  }}
                >
                  Unlink
                </Button>
              </>
            )}
          </div>

          {codingProfile && (
            <div className="rounded border p-3 space-y-2 bg-background">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold">
                  @{codingProfile.leetcodeUsername}{" "}
                  {/* Verification is optional: an unverified claim still shows the linked profile and its numbers. */}
                  <span
                    className={`ml-2 rounded px-1.5 py-0.5 text-[10px] border ${
                      codingProfile.verified
                        ? "border-success/40 bg-success/10 text-success"
                        : "border-border bg-muted text-muted-foreground"
                    }`}
                  >
                    {codingProfile.verified ? "Verified" : "Unverified claim"}
                  </span>
                </div>
                <div className="text-muted-foreground">
                  Status: {codingProfile.lastSyncStatus}
                  {codingProfile.isStale ? " (Stale)" : ""}
                  {codingProfile.lastSyncedAt
                    ? ` • Synced ${new Date(codingProfile.lastSyncedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`
                    : ""}
                </div>
              </div>

              {/* Sync failures are surfaced instead of silently showing zeros */}
              {(codingProfile.lastSyncStatus !== "SUCCESS" || codingProfile.isStale) && (
                <div className="rounded border border-destructive/40 bg-destructive/5 p-2 text-[11px] text-destructive space-y-0.5">
                  <p className="font-semibold">
                    LeetCode sync problem — status {codingProfile.lastSyncStatus}
                    {codingProfile.isStale ? " (figures below are stale)" : ""}
                  </p>
                  {codingProfile.lastSyncError && <p>{codingProfile.lastSyncError}</p>}
                  <p className="text-muted-foreground">
                    Last known totals are kept and never reset to zero. Press <strong>Sync Now</strong> to retry.
                  </p>
                </div>
              )}
              {!codingProfile.verified && codingProfile.verificationCode && (
                <p className="text-[11px] text-muted-foreground">
                  Optional ownership verification: add <code className="font-mono font-semibold">{codingProfile.verificationCode}</code> to your LeetCode public Bio and click <strong>Sync Now</strong>.
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="rounded border px-3 py-2 bg-muted/20">
                    <div className="text-[10px] text-muted-foreground">Total Solved</div>
                    <div className="font-bold text-base text-[#2D493B] dark:text-emerald-300">{codingProfile.totalSolved}</div>
                  </div>
                  <div className="rounded border px-3 py-2 bg-muted/20">
                    <div className="text-[10px] text-muted-foreground">Coding Points</div>
                    <div className="font-bold text-base text-[#FF7F50]">{codingProfile.codingPoints}</div>
                  </div>
                  {codingProfile.contestRating != null && (
                    <div className="rounded border px-3 py-2 bg-muted/20">
                      <div className="text-[10px] text-muted-foreground">Contest Rating</div>
                      <div className="font-bold text-base">{codingProfile.contestRating}</div>
                    </div>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowLcBreakdown((v) => !v)}
                  className="gap-1.5 text-xs"
                  aria-expanded={showLcBreakdown}
                >
                  {showLcBreakdown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {showLcBreakdown ? "Hide Difficulty Breakdown" : "View Difficulty Breakdown"}
                </Button>
              </div>
              {showLcBreakdown && (() => {
                const easy = Number(codingProfile.easySolved || 0);
                const med = Number(codingProfile.mediumSolved || 0);
                const hard = Number(codingProfile.hardSolved || 0);
                const total = Math.max(1, easy + med + hard);
                return (
                  <div className="space-y-2 pt-2 border-t">
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded border border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/20 p-2">
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">Easy</div>
                        <div className="font-bold text-sm">{easy}</div>
                      </div>
                      <div className="rounded border border-amber-500/30 bg-amber-50/40 dark:bg-amber-950/20 p-2">
                        <div className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">Medium</div>
                        <div className="font-bold text-sm">{med}</div>
                      </div>
                      <div className="rounded border border-red-500/30 bg-red-50/40 dark:bg-red-950/20 p-2">
                        <div className="text-[10px] text-red-700 dark:text-red-400 font-semibold">Hard</div>
                        <div className="font-bold text-sm">{hard}</div>
                      </div>
                    </div>
                    <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-muted" aria-label="Difficulty distribution">
                      <div className="bg-emerald-600 h-full" style={{ width: `${Math.round((easy / total) * 100)}%` }} />
                      <div className="bg-amber-500 h-full" style={{ width: `${Math.round((med / total) * 100)}%` }} />
                      <div className="bg-red-600 h-full" style={{ width: `${Math.round((hard / total) * 100)}%` }} />
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      Distribution: Easy {Math.round((easy / total) * 100)}% • Medium {Math.round((med / total) * 100)}% • Hard {Math.round((hard / total) * 100)}%
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </CardContent>
      </Card>
    </PageShell>
  );
}

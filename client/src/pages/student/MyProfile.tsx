"use client";

import { useState, useEffect, useCallback } from "react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Mail, Phone, Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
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
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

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
  }, [loadProfile]);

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

  if (!profile) {
    return (
      <PageShell title="My Profile" subtitle="Your academic and contact information">
        <div className="flex items-center justify-center h-64">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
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

      {profile.profileCompleted && (
        <div className="flex items-center gap-2 p-3 rounded border border-success bg-success/5">
          <CheckCircle2 className="h-4 w-4 text-success" />
          <p className="text-sm text-success/80 font-medium">Profile completed on {new Date(profile.profileCompletedAt || 0).toLocaleDateString()}</p>
        </div>
      )}
    </PageShell>
  );
}

"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";
import { api } from "@/services/api";

const settingsSchema = z.object({
  institutionName: z.string().min(1, "Institution name is required"),
  departmentName: z.string().min(1, "Department name is required"),
  academicYear: z.string().min(1, "Academic year is required"),
  smtpHost: z.string().optional(),
  smtpPort: z.string().optional(),
});

export function AdminSettings() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const form = useForm<z.infer<typeof settingsSchema>>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      institutionName: "",
      departmentName: "",
      academicYear: "",
      smtpHost: "",
      smtpPort: "",
    },
  });

  useEffect(() => {
    api.get("/admin/settings")
      .then((res) => {
        const data = res.data.data || {};
        form.setValue("institutionName", data.institutionName || "");
        form.setValue("departmentName", data.departmentName || "");
        form.setValue("academicYear", data.academicYear || "");
        form.setValue("smtpHost", data.smtpHost || "");
        form.setValue("smtpPort", data.smtpPort || "");
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function onSubmit(values: z.infer<typeof settingsSchema>) {
    setSaving(true);
    try {
      await api.post("/admin/settings", values);
    } catch (err: any) {
      console.error("Failed to save settings", err);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <PageShell title="Settings" subtitle="Institutional configuration and preferences">
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell title="Settings" subtitle="Institutional configuration and preferences">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 max-w-xl">
        <div className="space-y-2">
          <Label htmlFor="institutionName">Institution Name</Label>
          <Input id="institutionName" {...form.register("institutionName")} placeholder="CYNEX College of Engineering" />
          {form.formState.errors.institutionName && (
            <p className="text-xs text-destructive">{form.formState.errors.institutionName.message}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="departmentName">Department Name</Label>
          <Input id="departmentName" {...form.register("departmentName")} placeholder="Computer Science & Engineering" />
          {form.formState.errors.departmentName && (
            <p className="text-xs text-destructive">{form.formState.errors.departmentName.message}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="academicYear">Academic Year</Label>
          <Input id="academicYear" {...form.register("academicYear")} placeholder="2024-25" />
          {form.formState.errors.academicYear && (
            <p className="text-xs text-destructive">{form.formState.errors.academicYear.message}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="smtpHost">SMTP Host</Label>
          <Input id="smtpHost" {...form.register("smtpHost")} placeholder="smtp.college.edu" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="smtpPort">SMTP Port</Label>
          <Input id="smtpPort" {...form.register("smtpPort")} type="number" placeholder="587" />
        </div>
        <Button type="submit" className="w-full" disabled={saving}>
          {saving ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Save Settings
        </Button>
      </form>
    </PageShell>
  );
}

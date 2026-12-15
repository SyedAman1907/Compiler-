"use client";

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/components/ui/sonner";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Mail, Phone, Loader2 } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

const schema = z.object({
  email: z.string().email("Invalid email address"),
  mobileNumber: z.string().min(1, "Mobile number is required"),
});

export function ProfileComplete() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const form = useForm<{ email: string; mobileNumber: string }>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", mobileNumber: "" },
  });

  async function onSubmit(values: { email: string; mobileNumber: string }) {
    setLoading(true);
    try {
      const res = await api.put("/student/profile", values);
      const profile = res.data.data;
      toast.success("Profile completed successfully");
      navigate("/student/dashboard", { replace: true });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to complete profile");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout title="Complete Your Profile" subtitle="Tell us how to reach you">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-muted-foreground" />
            <Label htmlFor="email" className="sr-only">Email ID</Label>
          </div>
          <Input
            id="email"
            type="email"
            placeholder="you@example.com"
            autoComplete="email"
            {...form.register("email")}
          />
          {form.formState.errors.email && (
            <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Phone className="h-4 w-4 text-muted-foreground" />
            <Label htmlFor="mobileNumber" className="sr-only">Mobile Number</Label>
          </div>
          <Input
            id="mobileNumber"
            placeholder="+91 98765 43210"
            autoComplete="tel"
            {...form.register("mobileNumber")}
          />
          <p className="text-xs text-muted-foreground">
            Indian mobile number — will be normalized to +91 format.
          </p>
          {form.formState.errors.mobileNumber && (
            <p className="text-xs text-destructive">{form.formState.errors.mobileNumber.message}</p>
          )}
        </div>

        <div className="pt-2 text-xs text-muted-foreground">
          Your academic details are read-only and come from official records.
        </div>

        <Button type="submit" className="w-full bg-dark-espresso text-white hover:bg-dark-espresso/90" disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Save and Continue
        </Button>
      </form>
    </AuthLayout>
  );
}

"use client";

import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Lock, Loader2, Mail } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

export function ResetPassword() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const form = useForm<{ password: string }>({
    resolver: zodResolver(z.object({ password: z.string().min(8) })),
    defaultValues: { password: "" },
  });
  async function onSubmit(v: { password: string }) {
    setLoading(true);
    try {
      await api.post("/auth/reset-password", { token, newPassword: v.password });
      toast.success("Password reset successful");
      navigate("/login");
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Reset failed");
    } finally { setLoading(false); }
  }
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold">Reset Password</CardTitle>
          <CardDescription>Create a new password</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="password">New Password</Label>
              <Input id="password" type="password" {...form.register("password")} />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Reset Password
            </Button>
          </form>
        </CardContent>
        <CardFooter>
          <Mail className="mr-2 h-4 w-4 muted" /> Did not receive an email?
        </CardFooter>
      </Card>
    </div>
  );
}

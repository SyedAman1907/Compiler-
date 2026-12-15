"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { User, Mail, Building2, Loader2 } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

const schema = z.object({
  fullName: z.string().min(2),
  department: z.string().min(1),
  year: z.number(),
  semester: z.number(),
  section: z.string().min(1),
  collegeName: z.string().min(1),
});

export function StudentProfile() {
  const { data, isLoading } = useQuery({
    queryKey: ["user-profile"],
    queryFn: async () => {
      const res = await api.get("/users/me");
      return res.data.data.user;
    },
  });

  const [loading, setLoading] = useState(false);
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      fullName: data?.fullName || "",
      department: data?.department || "",
      year: data?.year || 1,
      semester: data?.semester || 1,
      section: data?.section || "",
      collegeName: data?.collegeName || "",
    },
  });

  async function onSubmit(v: z.infer<typeof schema>) {
    setLoading(true);
    try {
      await api.put("/users/me", v);
      toast.success("Profile updated");
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Update failed");
    } finally { setLoading(false); }
  }

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (!data) return <div className="p-6 text-center text-muted-foreground">Profile not found.</div>;

  return (
    <div className="p-6">
      <div className="flex flex-col md:flex-row gap-8">
        <div className="w-full md:w-72">
          <div className="h-24 w-24 rounded-full bg-dark-espresso flex items-center justify-center text-white text-2xl font-bold mx-auto mb-4">
            {data.fullName?.charAt(0) || "U"}
          </div>
          <h3 className="text-center font-semibold">{data.fullName}</h3>
          <p className="text-center text-xs text-muted-foreground">{data.email}</p>
          <p className="text-center text-xs text-muted-foreground mt-1">{data.registrationNumber}</p>
        </div>
        <div className="flex-1">
          <Card>
            <CardHeader>
              <CardTitle>Profile Information</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="fullName">Full Name</Label>
                  <Input id="fullName" {...form.register("fullName")} />
                </div>
                <div className="grid gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="department">Department</Label>
                    <Input id="department" {...form.register("department")} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="section">Section</Label>
                    <Input id="section" {...form.register("section")} />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="year">Year</Label>
                    <Input id="year" type="number" {...form.register("year")} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="semester">Semester</Label>
                    <Input id="semester" type="number" {...form.register("semester")} />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="collegeName">College Name</Label>
                  <Input id="collegeName" {...form.register("collegeName")} />
                </div>
                <div className="space-y-2">
                  <Label>Email</Label>
                  <Input value={data.email} disabled className="bg-muted" />
                </div>
                <div className="space-y-2">
                  <Label>Registration Number</Label>
                  <Input value={data.registrationNumber} disabled className="bg-muted" />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Save Changes
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

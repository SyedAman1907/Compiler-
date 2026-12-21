import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, Mail, Phone } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";
import { StatusBadge } from "@/components/ui/status-badge";

const schema = z.object({
  email: z.string().trim().email("Please enter a valid email address"),
  mobileNumber: z
    .string()
    .trim()
    .refine(
      (val) => {
        const cleaned = val.replace(/\s+/g, "").replace(/^(\+91|91|0)/, "");
        return /^[6-9]\d{9}$/.test(cleaned);
      },
      { message: "Enter a valid 10-digit Indian mobile number" }
    ),
  leetcodeUsername: z
    .string()
    .trim()
    .min(2, "LeetCode username or profile URL is required"),
});

export function ProfileComplete() {
  const navigate = useNavigate();
  const { user, student, setStudent } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const generatedEmail = (student?.registrationNumber || user?.registrationNumber || "")
    ? `${String(student?.registrationNumber || user?.registrationNumber).trim().toLowerCase()}@rgmcet.edu.in`
    : "";

  const form = useForm<{ email: string; mobileNumber: string; leetcodeUsername: string }>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: student?.email || generatedEmail,
      mobileNumber: student?.mobileNumber || "",
      leetcodeUsername: "",
    },
  });

  useEffect(() => {
    if (student?.profileCompleted) {
      navigate("/student/dashboard", { replace: true });
    }
  }, [student, navigate]);

  async function onSubmit(values: { email: string; mobileNumber: string; leetcodeUsername: string }) {
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await api.put("/student/profile", values);
      const profile = res.data?.data;
      if (profile) {
        setStudent({
          ...student,
          registrationNumber: profile.registrationNumber,
          fullName: profile.fullName,
          email: profile.email,
          mobileNumber: profile.mobileNumber,
          department: profile.department,
          academicYear: profile.academicYear,
          batch: profile.batch,
          year: profile.year,
          semester: profile.semester,
          section: profile.section,
          group: profile.group,
          profileCompleted: true,
        });
      }
      navigate("/student/dashboard", { replace: true });
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.error || "Failed to save contact details. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Complete Your Profile"
      subtitle="Verify your official academic record and provide contact details"
    >
      <div className="rounded-md border border-border bg-card p-6 shadow-sm space-y-5">
        {/* Read-only academic summary */}
        <div className="rounded-md border border-border bg-muted/30 p-3.5 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-foreground">
              {student?.fullName || user?.fullName}
            </span>
            <StatusBadge label={student?.registrationNumber || user?.registrationNumber || ""} variant="accent" />
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-muted-foreground">
            <span>Dept: {student?.department || user?.department || "CSE"}</span>
            <span>Batch: {student?.batch || "Official"}</span>
            <span>
              Year / Sem: {student?.year || user?.year || 3} / {student?.semester || user?.semester || 2}
            </span>
            <span>
              Section / Group: {student?.section || user?.section || "-"} / {student?.group || "-"}
            </span>
          </div>
        </div>

        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-xs font-medium">
              Email Address <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                placeholder="student@rgmcet.edu.in or personal email"
                autoComplete="email"
                className="pl-9 h-11"
                disabled={loading}
                {...form.register("email")}
              />
            </div>
            {form.formState.errors.email && (
              <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mobileNumber" className="text-xs font-medium">
              Mobile Number (+91) <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                id="mobileNumber"
                type="tel"
                placeholder="+91 9876543210"
                autoComplete="tel"
                className="pl-9 h-11"
                disabled={loading}
                {...form.register("mobileNumber")}
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Automatically normalized to +91 format. Contact details remain unverified until OTP confirmation.
            </p>
            {form.formState.errors.mobileNumber && (
              <p className="text-xs text-destructive">{form.formState.errors.mobileNumber.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="leetcodeUsername" className="text-xs font-medium">
              LeetCode Username or Profile URL <span className="text-destructive">*</span>
            </Label>
            <Input
              id="leetcodeUsername"
              type="text"
              placeholder="e.g., aman_codes or https://leetcode.com/u/aman_codes/"
              className="h-11"
              disabled={loading}
              {...form.register("leetcodeUsername")}
            />
            {form.formState.errors.leetcodeUsername && (
              <p className="text-xs text-destructive">{form.formState.errors.leetcodeUsername.message}</p>
            )}
          </div>

          {errorMsg && <Alert variant="destructive">{errorMsg}</Alert>}

          <Button type="submit" variant="orange" className="w-full h-11" disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saving Profile...
              </>
            ) : (
              "Save and Continue to Dashboard"
            )}
          </Button>
        </form>
      </div>
    </AuthLayout>
  );
}

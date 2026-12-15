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
import { User, Building2, Shield, Mail, Lock, Loader2, Eye, EyeOff, Calendar } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

type Role = "student" | "faculty" | "admin";

interface StudentLoginForm {
  role: "student";
  registrationNumber: string;
  dateOfBirth: string;
}

interface StaffLoginForm {
  role: "faculty" | "admin";
  loginId: string;
  password: string;
}

type LoginForm = StudentLoginForm | StaffLoginForm;

const studentSchema = z.object({
  role: z.literal("student"),
  registrationNumber: z.string().min(1, "Registration number is required"),
  dateOfBirth: z.string().min(1, "Date of birth is required"),
});

const staffSchema = z.object({
  role: z.union([z.literal("faculty"), z.literal("admin")]),
  loginId: z.string().min(1, "Email or faculty ID is required"),
  password: z.string().min(1, "Password is required"),
});

const ROLE_LABELS: Record<Role, string> = {
  student: "Student",
  faculty: "Faculty",
  admin: "Admin / HOD",
};

const ROLE_ICON_MAP: Record<Role, React.ElementType> = {
  student: User,
  faculty: Building2,
  admin: Shield,
};

const ROLES: Role[] = ["student", "faculty", "admin"];

export function Login() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);
  const [role, setRole] = useState<Role>("student");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const studentForm = useForm<StudentLoginForm>({
    resolver: zodResolver(studentSchema),
    defaultValues: { role: "student", registrationNumber: "", dateOfBirth: "" },
  });

  const staffForm = useForm<StaffLoginForm>({
    resolver: zodResolver(staffSchema),
    defaultValues: { role: "faculty", loginId: "", password: "" },
  });

  const isStudent = role === "student";

  async function onSubmit() {
    setLoading(true);
    try {
      if (isStudent) {
        const valid = await studentForm.trigger();
        if (!valid) return;
        const values = studentForm.getValues();
        const res = await api.post("/auth/student/dob-login", {
          registrationNumber: values.registrationNumber.trim().toUpperCase(),
          dateOfBirth: values.dateOfBirth,
        });
        const data = res.data.data || {};
        const user = data.user;
        const token = data.token || "";
        if (!user) {
          toast.error("Invalid response from server.");
          return;
        }
        setAuth(user, token);
        toast.success(`Welcome back, ${user.fullName || "student"}`);
        // First-time login: redirect to profile completion if contact info missing
        const student = data.student;
        if (student && student.profileCompleted === false) {
          navigate("/student/profile/complete", { replace: true });
        } else {
          navigate("/student/dashboard", { replace: true });
        }
        return;
      }

      const valid = await staffForm.trigger();
      if (!valid) return;
      const values = staffForm.getValues();
      const res = await api.post("/auth/login", {
        email: values.loginId.trim(),
        password: values.password,
        role: values.role,
      });
      const data = res.data.data || {};
      const user = data.user;
      const token = data.token || "";
      if (!user) {
        toast.error("Invalid response from server.");
        return;
      }

      // Never trust frontend role; verify against backend
      const backendRole = String(user.role).toUpperCase();
      let expected: string;
      if (values.role === "faculty") expected = "FACULTY";
      else expected = values.role === "admin" ? "ADMIN" : "ADMIN";

      const isAdminMatch =
        values.role === "admin" &&
        (backendRole === "ADMIN" || backendRole === "SUPER_ADMIN");

      if (backendRole !== expected && !isAdminMatch) {
        toast.error(
          `This account is registered as ${backendRole}. Please sign in as ${values.role}.`
        );
        return;
      }

      setAuth(user, token);
      toast.success(`Welcome back, ${user.fullName || "user"}`);

      if (backendRole === "ADMIN" || backendRole === "SUPER_ADMIN") {
        navigate("/admin/dashboard", { replace: true });
      } else if (backendRole === "FACULTY") {
        navigate("/faculty/dashboard", { replace: true });
      } else {
        navigate("/student/dashboard", { replace: true });
      }
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Login failed. Please check your credentials.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout title="Sign in to CodeArena" subtitle="Academic Laboratory Portal">
      <div className="space-y-5">
        {/* Role selection */}
        <div className="space-y-3">
          <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Sign in as
          </Label>
          <div className="grid grid-cols-3 gap-2">
            {ROLES.map((r) => {
              const Icon = ROLE_ICON_MAP[r];
              return (
                <Button
                  key={r}
                  type="button"
                  variant={role === r ? "default" : "outline"}
                  className="w-full justify-between text-sm font-medium border-border"
                  onClick={() => {
                    setRole(r);
                    studentForm.reset({ role: "student", registrationNumber: "", dateOfBirth: "" });
                    staffForm.reset({ role: "faculty", loginId: "", password: "" });
                  }}
                >
                  <span>{ROLE_LABELS[r]}</span>
                  <Icon className="h-4 w-4" />
                </Button>
              );
            })}
          </div>
        </div>

        {isStudent ? (
          <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="registrationNumber">Registration Number</Label>
              <Input
                id="registrationNumber"
                placeholder="e.g. 24CS3A0001"
                maxLength={20}
                {...studentForm.register("registrationNumber")}
                className="uppercase"
                onChange={(e) => {
                  studentForm.setValue("registrationNumber", e.target.value.toUpperCase());
                }}
              />
              {studentForm.formState.errors.registrationNumber && (
                <p className="text-xs text-destructive">{studentForm.formState.errors.registrationNumber.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="dateOfBirth">Date of Birth</Label>
              <div className="relative">
                <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="dateOfBirth"
                  type="date"
                  {...studentForm.register("dateOfBirth")}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Format: DD/MM/YYYY — verified against official HOD-imported credentials.
              </p>
              {studentForm.formState.errors.dateOfBirth && (
                <p className="text-xs text-destructive">{studentForm.formState.errors.dateOfBirth.message}</p>
              )}
            </div>

            <Button type="submit" className="w-full bg-accent text-accent-foreground hover:bg-accent/90" disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Sign In
            </Button>
          </form>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="loginId">{role === "faculty" ? "Institutional Email / Faculty ID" : "Institutional Email"}</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="loginId"
                  type={role === "faculty" ? "text" : "email"}
                  placeholder={role === "faculty" ? "e.g. FAC001 or faculty@college.edu" : "e.g. admin@college.edu"}
                  {...staffForm.register("loginId")}
                  className="pl-10"
                />
              </div>
              {staffForm.formState.errors.loginId && (
                <p className="text-xs text-destructive">{staffForm.formState.errors.loginId.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-muted-foreground" />
                <Label htmlFor="password" className="sr-only">Password</Label>
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Password"
                  {...staffForm.register("password")}
                  className="pl-9"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:bg-secondary"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                </Button>
              </div>
              {staffForm.formState.errors.password && (
                <p className="text-xs text-destructive">{staffForm.formState.errors.password.message}</p>
              )}
            </div>

            <Button type="submit" className="w-full bg-accent text-accent-foreground hover:bg-accent/90" disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Sign In
            </Button>
          </form>
        )}

        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="link"
            size="sm"
            className="text-xs text-dark-espresso underline-offset-4"
            onClick={() => navigate("/forgot-password")}
          >
            Forgot password?
          </Button>
          <span className="text-xs text-muted-foreground">
            No public registration. Credentials are issued by the HOD.
          </span>
        </div>
      </div>
    </AuthLayout>
  );
}

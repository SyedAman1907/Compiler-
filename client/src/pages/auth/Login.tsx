import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Building2, Loader2, Shield, User } from "lucide-react";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { AuthLayout } from "@/components/auth/AuthLayout";
import {
  WelcomeIntroOverlay,
  hasSeenWelcomeIntro,
} from "@/components/auth/WelcomeIntroOverlay";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { DateInput, isValidCalendarDmy } from "@/components/ui/date-input";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

type RoleTab = "student" | "faculty" | "admin";

const ROLE_TABS: Array<{ id: RoleTab; label: string; icon: React.ElementType }> = [
  { id: "student", label: "Student", icon: User },
  { id: "faculty", label: "Faculty", icon: Building2 },
  { id: "admin", label: "Admin / HOD", icon: Shield },
];

function extractAuthError(err: any): string {
  if (!err?.response) {
    return "Unable to reach the server. Please check your connection and try again.";
  }
  const status = err.response.status;
  const serverMsg = err.response.data?.error || err.response.data?.message;

  if (status === 429) {
    return serverMsg || "Too many login attempts. Please wait a few minutes before trying again.";
  }
  if (status === 503) {
    return "Database or authentication service is temporarily unavailable. Please try again shortly.";
  }
  if (serverMsg && typeof serverMsg === "string") {
    return serverMsg;
  }
  if (status === 401) {
    return "Invalid credentials. Please verify your details and try again.";
  }
  if (status === 403) {
    return "Access restricted for this account. Please contact your administrator.";
  }
  return "Sign in failed. Please check your credentials and try again.";
}

export function Login() {
  const navigate = useNavigate();
  const { user, token, student, setAuth } = useAuthStore();

  const [role, setRole] = useState<RoleTab>("student");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showWelcome, setShowWelcome] = useState(
    () => !(user && token) && !hasSeenWelcomeIntro()
  );
  const handleWelcomeComplete = useCallback(() => setShowWelcome(false), []);

  // Redirect already authenticated users
  useEffect(() => {
    if (user && token) {
      const r = String(user.role).toUpperCase();
      if (r === "ADMIN" || r === "SUPER_ADMIN") {
        navigate("/admin/dashboard", { replace: true });
      } else if (r === "FACULTY") {
        navigate("/faculty/dashboard", { replace: true });
      } else if (student && student.profileCompleted === false) {
        navigate("/student/profile/complete", { replace: true });
      } else {
        navigate("/student/dashboard", { replace: true });
      }
    }
  }, [user, token, student, navigate]);

  function handleRoleChange(nextRole: RoleTab) {
    setRole(nextRole);
    setAuthError(null);
    if (nextRole !== "student") {
      setRegistrationNumber("");
      setDateOfBirth("");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);

    if (role === "student") {
      const reg = registrationNumber.trim().toUpperCase();
      const dob = dateOfBirth.trim();
      if (!reg || !/^[0-9A-Z]{6,16}$/.test(reg)) {
        setAuthError("Please enter a valid Registration Number (e.g. 24091A0514).");
        return;
      }
      const dobCheck = isValidCalendarDmy(dob);
      if (!dobCheck.valid) {
        setAuthError(dobCheck.reason || "Please enter a valid Date of Birth in DD/MM/YYYY format.");
        return;
      }

      setLoading(true);
      try {
        const res = await api.post("/auth/student/dob-login", {
          registrationNumber: reg,
          dateOfBirth: dob,
        });
        const payload = res.data?.data;
        if (!payload?.user || !payload?.token) {
          setAuthError("Unexpected response from authentication server.");
          return;
        }
        // Clear sensitive form state immediately upon successful login
        setRegistrationNumber("");
        setDateOfBirth("");
        setAuth(payload.user, payload.token, payload.student || null);
        if (payload.student && payload.student.profileCompleted === false) {
          navigate("/student/profile/complete", { replace: true });
        } else {
          navigate("/student/dashboard", { replace: true });
        }
      } catch (err: any) {
        setAuthError(extractAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    // Faculty or Admin/HOD login
    const identifier = loginId.trim();
    if (!identifier) {
      setAuthError(
        role === "faculty"
          ? "Institutional email or Faculty ID is required."
          : "Institutional email is required."
      );
      return;
    }
    if (!password) {
      setAuthError("Password is required.");
      return;
    }

    setLoading(true);
    try {
      const res = await api.post("/auth/login", {
        loginId: identifier,
        email: identifier.includes("@") ? identifier : undefined,
        password,
        role,
      });
      const payload = res.data?.data;
      if (!payload?.user || !payload?.token) {
        setAuthError("Unexpected response from authentication server.");
        return;
      }
      setAuth(payload.user, payload.token, null);
      const backendRole = String(payload.user.role).toUpperCase();
      if (backendRole === "ADMIN" || backendRole === "SUPER_ADMIN") {
        navigate("/admin/dashboard", { replace: true });
      } else if (backendRole === "FACULTY") {
        navigate("/faculty/dashboard", { replace: true });
      } else {
        navigate("/student/dashboard", { replace: true });
      }
    } catch (err: any) {
      setAuthError(extractAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <WelcomeIntroOverlay
        open={showWelcome && !(user && token)}
        onComplete={handleWelcomeComplete}
      />
      <AuthLayout
        title="Welcome Back"
        subtitle="Sign in to RGMCSE Compiler • Department of Computer Science and Engineering"
        onReplayIntro={() => setShowWelcome(true)}
      >
      <div className="rounded-[24px] border border-border bg-card p-6 sm:p-8 shadow-sm">
        {/* Role tabs */}
        <div className="mb-5">
          <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2 block">
            Select Portal Role
          </Label>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-muted/50 p-1.5 border border-border">
            {ROLE_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = role === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleRoleChange(tab.id)}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-medium transition-colors whitespace-nowrap",
                    active
                      ? "bg-card text-foreground shadow-sm border border-border font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          autoComplete={role === "student" ? "off" : "on"}
          className="space-y-4"
        >
          {role === "student" ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="reg-number" className="text-xs font-medium">
                  Registration Number
                </Label>
                <Input
                  id="reg-number"
                  name="rgmcse_student_reg_field"
                  type="text"
                  autoComplete="off"
                  data-lpignore="true"
                  data-form-type="other"
                  placeholder="24091A05XX"
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value.replace(/\s+/g, "").toUpperCase())}
                  disabled={loading}
                  className="h-11 font-mono uppercase"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dob-input" className="text-xs font-medium">
                  Date of Birth <span className="text-muted-foreground font-normal">(DD/MM/YYYY)</span>
                </Label>
                <DateInput
                  id="dob-input"
                  value={dateOfBirth}
                  onChange={setDateOfBirth}
                  disabled={loading}
                  aria-label="Date of Birth"
                />
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="login-id" className="text-xs font-medium">
                  {role === "faculty" ? "Institutional Email or Faculty ID" : "Administrator Email"}
                </Label>
                <Input
                  id="login-id"
                  type={role === "admin" ? "email" : "text"}
                  autoComplete="username"
                  placeholder={role === "faculty" ? "faculty@rgmcet.edu.in or FAC001" : "hod@rgmcet.edu.in"}
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  disabled={loading}
                  className="h-11"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password-input" className="text-xs font-medium">
                    Password
                  </Label>
                  <Link
                    to="/forgot-password"
                    className="text-xs text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <PasswordInput
                  id="password-input"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                />
              </div>
            </>
          )}

          {/* Persistent inline authentication error directly above Sign In button */}
          {authError && (
            <Alert variant="destructive" data-testid="auth-error">
              {authError}
            </Alert>
          )}

          <Button
            type="submit"
            variant="orange"
            className="w-full h-11 text-sm"
            disabled={loading}
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Signing In...
              </>
            ) : (
              "Sign In"
            )}
          </Button>

          {role === "student" && (
            <p className="text-center text-xs text-muted-foreground pt-1">
              Credentials not configured or locked?{" "}
              <span className="font-medium text-foreground">Contact Administrator / HOD</span>
            </p>
          )}
        </form>
      </div>
      </AuthLayout>
    </>
  );
}

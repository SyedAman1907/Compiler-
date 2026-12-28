import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Code2, Loader2, Mail, Phone, ShieldCheck } from "lucide-react";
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

const PLACEHOLDER_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "invalid",
  "placeholder.com",
  "college.edu",
  "temp.com",
]);

function isValidLeetCodeUrlInput(raw: string): boolean {
  const val = raw.trim();
  if (!val) return false;
  if (/^(javascript|data|vbscript|file):/i.test(val)) return false;
  if (/linkedin\.com|github\.com|codeforces\.com|codechef\.com|hackerrank\.com/i.test(val)) return false;
  if (/^https?:\/\//i.test(val) || val.includes("leetcode.com")) {
    try {
      const u = new URL(/^https?:\/\//i.test(val) ? val : `https://${val}`);
      if (!/^(www\.)?leetcode\.com$/i.test(u.hostname)) return false;
      const parts = u.pathname.split("/").filter(Boolean);
      const blocked = new Set([
        "problems", "problemset", "contest", "contests", "explore",
        "discuss", "studyplan", "tag", "submissions", "settings", "profile",
      ]);
      if (parts.length === 0 || blocked.has(parts[0].toLowerCase())) return false;
      const uname = parts[0].toLowerCase() === "u" ? parts[1] || "" : parts[0];
      return /^[A-Za-z0-9_-]{2,40}$/.test(uname);
    } catch {
      return false;
    }
  }
  return /^[A-Za-z0-9_-]{2,40}$/.test(val.replace(/^@/, ""));
}

interface VerifiedLcPreview {
  username: string;
  profileUrl: string;
  easySolved: number;
  mediumSolved: number;
  hardSolved: number;
  totalSolved: number;
  contestRating: number | null;
}

export function ProfileComplete() {
  const navigate = useNavigate();
  const { user, student, setStudent } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [checkingLc, setCheckingLc] = useState(false);
  const [verifiedLc, setVerifiedLc] = useState<VerifiedLcPreview | null>(null);
  const [lcError, setLcError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const regNo = String(student?.registrationNumber || user?.registrationNumber || "").trim().toLowerCase();

  const schema = z.object({
    email: z
      .string()
      .trim()
      .email("Please enter a valid active email address")
      .refine(
        (val) => {
          const clean = val.toLowerCase();
          const [local, domain] = clean.split("@");
          if (!local || !domain || PLACEHOLDER_DOMAINS.has(domain)) return false;
          if (/^(test|demo|fake|placeholder|noreply|temp)/.test(local)) return false;
          if (regNo && clean === `${regNo}@rgmcet.edu.in`) return false;
          return true;
        },
        { message: "System-generated or placeholder emails cannot be used. Enter your actual active email." }
      ),
    mobileNumber: z
      .string()
      .trim()
      .refine((val) => !/[A-Za-z]/.test(val), { message: "Mobile number must contain digits only" })
      .refine(
        (val) => {
          const cleaned = val.replace(/[\s()-]/g, "").replace(/^(\+91|91|0)/, "");
          return /^[6-9]\d{9}$/.test(cleaned);
        },
        { message: "Enter a valid 10-digit Indian mobile number starting with 6–9" }
      ),
    leetcodeUsername: z
      .string()
      .trim()
      .min(2, "LeetCode profile URL or username is required")
      .refine(isValidLeetCodeUrlInput, {
        message: "Enter a valid LeetCode user profile URL (e.g. https://leetcode.com/u/username/)",
      }),
  });

  const existingEmail = student?.email || "";
  const isExistingEmailPlaceholder =
    !existingEmail ||
    PLACEHOLDER_DOMAINS.has(existingEmail.toLowerCase().split("@")[1] || "") ||
    (Boolean(regNo) && existingEmail.toLowerCase() === `${regNo}@rgmcet.edu.in`);

  const form = useForm<{ email: string; mobileNumber: string; leetcodeUsername: string }>({
    resolver: zodResolver(schema),
    mode: "onChange",
    defaultValues: {
      email: isExistingEmailPlaceholder ? "" : existingEmail,
      mobileNumber: (student?.mobileNumber || "").replace(/^\+91/, ""),
      leetcodeUsername: "",
    },
  });

  const lcValue = form.watch("leetcodeUsername");

  useEffect(() => {
    if (student?.profileCompleted) {
      navigate("/student/dashboard", { replace: true });
    }
  }, [student, navigate]);

  // Pre-populate any already valid saved fields from server (never rely on localStorage alone!)
  useEffect(() => {
    api
      .get("/student/profile")
      .then((res) => {
        const p = res.data?.data;
        if (!p) return;
        if (p.profileCompleted) {
          setStudent({ ...student, ...p, profileCompleted: true });
          navigate("/student/dashboard", { replace: true });
          return;
        }
        if (p.email) form.setValue("email", p.email, { shouldValidate: true });
        if (p.mobileNumber) {
          form.setValue("mobileNumber", String(p.mobileNumber).replace(/^\+91/, ""), {
            shouldValidate: true,
          });
        }
        if (p.leetcode?.profileUrl) {
          form.setValue("leetcodeUsername", p.leetcode.profileUrl, { shouldValidate: true });
          setVerifiedLc(p.leetcode);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleVerifyLeetCode() {
    const raw = form.getValues("leetcodeUsername").trim();
    if (!isValidLeetCodeUrlInput(raw)) {
      setLcError("Enter a valid LeetCode profile URL (e.g. https://leetcode.com/u/username/).");
      return;
    }
    setCheckingLc(true);
    setLcError(null);
    setVerifiedLc(null);
    try {
      const res = await api.post("/student/profile/validate-leetcode", { leetcodeUsername: raw });
      const data = res.data?.data as VerifiedLcPreview;
      setVerifiedLc(data);
      form.setValue("leetcodeUsername", data.profileUrl, { shouldValidate: true });
    } catch (err: any) {
      setLcError(
        err?.response?.data?.error ||
          "Could not verify LeetCode profile right now. Please retry."
      );
    } finally {
      setCheckingLc(false);
    }
  }

  async function onSubmit(values: { email: string; mobileNumber: string; leetcodeUsername: string }) {
    if (loading || checkingLc) return;
    setErrorMsg(null);
    setLcError(null);
    setLoading(true);
    try {
      const res = await api.put("/student/profile", {
        email: values.email.trim(),
        mobileNumber: `+91${values.mobileNumber.replace(/[\s()-]/g, "").replace(/^(\+91|91|0)/, "")}`,
        leetcodeUsername: values.leetcodeUsername.trim(),
      });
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
      const msg = err?.response?.data?.error || "Failed to save profile details. Please try again.";
      setErrorMsg(msg);
      if (/leetcode/i.test(msg)) setLcError(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Complete Your Student Profile"
      subtitle="One-time onboarding required before accessing laboratories and the compiler"
    >
      <div className="rounded-xl border border-[#2D493B]/25 bg-card p-6 shadow-sm space-y-5">
        {/* Read-only official academic record */}
        <div className="rounded-lg border border-[#2D493B]/20 bg-[#F3EADB]/60 dark:bg-zinc-900 p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-['Quicksand',sans-serif] font-bold text-[#2D493B] dark:text-[#F3EADB]">
              {student?.fullName || user?.fullName}
            </span>
            <StatusBadge
              label={student?.registrationNumber || user?.registrationNumber || ""}
              variant="accent"
            />
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-muted-foreground">
            <span>Department: {student?.department || user?.department || "CSE"}</span>
            <span>Academic Year: {student?.academicYear || "2026-2027"}</span>
            <span>
              Year / Semester: {student?.year || user?.year || 3} / {student?.semester || user?.semester || 2}
            </span>
            <span>Read-only official record</span>
          </div>
        </div>

        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
          {/* Email */}
          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-xs font-medium">
              Email Address <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                placeholder="yourname@gmail.com"
                autoComplete="email"
                className="pl-9 h-11"
                disabled={loading}
                {...form.register("email")}
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Enter your active email address. Format validation does not mark email ownership verified.
            </p>
            {form.formState.errors.email && (
              <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
            )}
          </div>

          {/* Mobile (+91) */}
          <div className="space-y-1.5">
            <Label htmlFor="mobileNumber" className="text-xs font-medium">
              Mobile Number <span className="text-destructive">*</span>
            </Label>
            <div className="flex">
              <span className="inline-flex items-center rounded-l-md border border-r-0 border-input bg-[#F3EADB]/60 dark:bg-zinc-800 px-3 text-xs font-semibold text-[#2D493B] dark:text-[#F3EADB]">
                +91
              </span>
              <div className="relative flex-1">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="mobileNumber"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="9876543210"
                  autoComplete="tel-national"
                  className="pl-9 h-11 rounded-l-none"
                  disabled={loading}
                  {...form.register("mobileNumber")}
                />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Stored in +91 international format. Not treated as OTP-verified.
            </p>
            {form.formState.errors.mobileNumber && (
              <p className="text-xs text-destructive">{form.formState.errors.mobileNumber.message}</p>
            )}
          </div>

          {/* LeetCode Profile URL */}
          <div className="space-y-1.5">
            <Label htmlFor="leetcodeUsername" className="text-xs font-medium">
              LeetCode Profile URL <span className="text-destructive">*</span>
            </Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Code2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="leetcodeUsername"
                  type="text"
                  placeholder="https://leetcode.com/u/username/"
                  className="pl-9 h-11"
                  disabled={loading || checkingLc}
                  {...form.register("leetcodeUsername", {
                    onChange: () => {
                      setVerifiedLc(null);
                      setLcError(null);
                    },
                  })}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="h-11 shrink-0 border-[#2D493B]/30 text-[#2D493B] dark:text-[#F3EADB]"
                disabled={checkingLc || loading || !lcValue.trim()}
                onClick={() => void handleVerifyLeetCode()}
              >
                {checkingLc ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify"}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Profile existence check only — account ownership verification can be completed later in My Profile.
            </p>
            {form.formState.errors.leetcodeUsername && (
              <p className="text-xs text-destructive">{form.formState.errors.leetcodeUsername.message}</p>
            )}
            {lcError && <p className="text-xs text-destructive">{lcError}</p>}
            {verifiedLc && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Public LeetCode profile found: {verifiedLc.username}
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] text-emerald-900/80 dark:text-emerald-200/80">
                  <span>Total: <strong>{verifiedLc.totalSolved}</strong></span>
                  <span>Easy: {verifiedLc.easySolved}</span>
                  <span>Medium: {verifiedLc.mediumSolved}</span>
                  <span>Hard: {verifiedLc.hardSolved}</span>
                  {verifiedLc.contestRating ? <span>Rating: {verifiedLc.contestRating}</span> : null}
                </div>
              </div>
            )}
          </div>

          {errorMsg && <Alert variant="destructive">{errorMsg}</Alert>}

          <Button
            type="submit"
            className="w-full h-11 bg-[#FF7F50] hover:bg-[#FF7F50]/90 text-white font-semibold"
            disabled={loading || checkingLc || !form.formState.isValid}
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Validating &amp; Completing Profile...
              </>
            ) : (
              <>
                <ShieldCheck className="mr-2 h-4 w-4" />
                Complete Profile &amp; Continue
              </>
            )}
          </Button>
        </form>
      </div>
    </AuthLayout>
  );
}

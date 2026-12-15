"use client";

import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";
  const navigate = useNavigate();
  const [status, setStatus] = useState<"verifying" | "success" | "error">("verifying");

  useEffect(() => {
    if (!token) { setStatus("error"); return; }
    api.post("/auth/verify-email", { token })
      .then(() => { setStatus("success"); })
      .catch(() => { setStatus("error"); });
  }, [token]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md text-center">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold">
            {status === "success" ? "Email Verified" : status === "error" ? "Verification Failed" : "Verifying..."}
          </CardTitle>
          <CardDescription>
            {status === "success"
              ? "Your email has been verified. You can now sign in."
              : status === "error"
              ? "The verification link is invalid or expired."
              : "Please wait while we verify your email..."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {status === "verifying" && <Loader2 className="mx-auto h-6 w-6 animate-spin" />}
        </CardContent>
        <CardFooter>
          {status === "success" && (
            <Button asChild onClick={() => navigate("/login")}>Go to Sign In</Button>
          )}
          {status === "error" && (
            <Button variant="outline" asChild onClick={() => navigate("/login")}>Go to Sign In</Button>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}

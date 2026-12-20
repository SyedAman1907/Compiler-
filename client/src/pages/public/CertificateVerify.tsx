"use client";

import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, Loader2, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CertificateVerify() {
  const { certificateId } = useParams();
  const { data, isLoading } = useQuery({
    queryKey: ["certificate", certificateId],
    queryFn: async () => {
      const res = await api.get(`/certificates/verify/${certificateId}`);
      return res.data.data;
    },
    enabled: !!certificateId,
  });

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1 text-center">
          <CardTitle className="text-2xl font-bold">Certificate Verification</CardTitle>
          <CardDescription>Verify the authenticity of an RGMCSE certificate</CardDescription>
        </CardHeader>
        <CardContent className="text-center">
          {isLoading ? (
            <div className="flex flex-col items-center gap-4 py-8">
              <Loader2 className="h-6 w-6 animate-spin" />
              <p className="text-muted-foreground">Verifying...</p>
            </div>
          ) : data ? (
            <div className="space-y-4">
              <div className="h-20 w-20 mx-auto rounded-xl bg-muted p-4 flex items-center justify-center">
                <QrCode className="h-12 w-12 text-muted-foreground" />
              </div>
              <p className="font-semibold">{data.certificateId}</p>
              <p className="text-muted-foreground text-sm">{data.user?.fullName}</p>
              <Badge variant="default">{data.type.replace(/_/g, " ").toLowerCase()}</Badge>
              {data.contest && <p className="text-sm text-muted-foreground mt-2">{data.contest.title}</p>}
            </div>
          ) : (
            <div className="py-8">
              <CheckCircle2 className="mx-auto h-8 w-8 text-destructive" />
              <p className="mt-2 text-sm font-medium">Certificate not found</p>
              <p className="text-xs text-muted-foreground">The certificate ID could not be verified.</p>
            </div>
          )}
        </CardContent>
        <CardFooter>
          <Button variant="outline" className="w-full">Verify Another</Button>
        </CardFooter>
      </Card>
    </div>
  );
}

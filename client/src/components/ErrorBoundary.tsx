"use client";

import { useState, ReactNode, ErrorInfo, Component } from "react";
import { Button } from "@/components/ui/button";
import { RefreshCw, AlertCircle } from "lucide-react";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error("[ErrorBoundary] Caught error:", error, errorInfo);
  }

  reset = () => {
    const msg = this.state.error?.message || "";
    const isChunkError =
      /Failed to fetch dynamically imported module|ChunkLoadError|Importing a module script failed|Loading chunk/i.test(
        msg
      );
    if (isChunkError) {
      try {
        sessionStorage.removeItem("rgmcse_chunk_reload_v1");
      } catch {}
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      const msg = this.state.error?.message || "";
      const isChunkError =
        /Failed to fetch dynamically imported module|ChunkLoadError|Importing a module script failed|Loading chunk/i.test(
          msg
        );
      const fallback = this.props.fallback || (
        <div className="flex min-h-[60vh] items-center justify-center bg-background px-4">
          <Card className="w-full max-w-md">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-destructive" />
                {isChunkError ? "Application update available" : "Something went wrong"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                {isChunkError
                  ? "A newer version of RGMCSE Compiler was deployed. Reload to fetch the latest page."
                  : msg || "An unexpected error occurred."}
              </p>
            </CardContent>
            <CardFooter className="flex gap-2">
              <Button onClick={this.reset} className="w-full">
                <RefreshCw className="mr-2 h-4 w-4" />
                {isChunkError ? "Reload Page" : "Try again"}
              </Button>
            </CardFooter>
          </Card>
        </div>
      );
      return <>{fallback}</>;
    }

    return <>{this.props.children}</>;
  }
}

"use client";

import { ReactNode } from "react";
import { BookOpen, GraduationCap, Code2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface AuthLayoutProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
}

export function AuthLayout({ children, title, subtitle }: AuthLayoutProps) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm">
        {/* Branded header */}
        <header className="flex flex-col items-center gap-2 mb-8">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded bg-dark-espresso flex items-center justify-center text-white shadow-sm">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="text-left">
              <div className="text-sm font-bold tracking-tight text-dark-espresso">CYNEX</div>
              <div className="text-[10px] text-muted-foreground tracking-widest uppercase">CodeArena</div>
            </div>
          </div>
          {title && (
            <div className="text-center">
              <h1 className="text-lg font-bold text-dark-espresso tracking-tight">{title}</h1>
              {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
            </div>
          )}
        </header>

        <main>{children}</main>

        {/* Branded footer */}
        <footer className="mt-10 pt-6 border-t border-border">
          <div className="text-center space-y-1">
            <p className="text-xs font-medium text-dark-espresso">
              Rajeev Gandhi Memorial College of Engineering & Technology
            </p>
            <p className="text-xs text-muted-foreground">
              Department of Computer Science & Engineering
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}

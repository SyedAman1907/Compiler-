"use client";

import { ReactNode } from "react";

interface AuthLayoutProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
}

export function AuthLayout({ children, title, subtitle }: AuthLayoutProps) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-[490px]">
        {/* Institutional Branded Header */}
        <header className="flex flex-col items-center gap-3 mb-6">
          <div className="w-full rounded-2xl border border-border bg-card px-4 py-3 shadow-sm flex items-center justify-between gap-3">
            <img
              src="/assets/branding/rgmcet-logo.jpg"
              alt="RGMCET College Logo"
              width={48}
              height={48}
              className="h-12 w-12 shrink-0 rounded-md object-contain bg-white p-0.5 border border-border"
            />
            <div className="text-center min-w-0">
              <p className="text-xs font-bold tracking-tight text-primary leading-snug">
                RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING & TECHNOLOGY
              </p>
              <p className="text-[10px] text-muted-foreground">
                (Autonomous) • Nandyal - 518501, Andhra Pradesh
              </p>
              <p className="text-[11px] font-semibold text-foreground mt-0.5">
                Dept. of Computer Science & Engineering • RGMCSE Compiler
              </p>
            </div>
            <img
              src="/assets/branding/cse-logo.png"
              alt="CSE Department Logo"
              width={48}
              height={48}
              className="h-12 w-12 shrink-0 rounded-md object-contain bg-white p-0.5 border border-border"
            />
          </div>

          {title && (
            <div className="text-center mt-1">
              <h1 className="text-lg font-bold text-foreground tracking-tight">{title}</h1>
              {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
            </div>
          )}
        </header>

        <main>{children}</main>

        {/* Branded footer */}
        <footer className="mt-8 pt-5 border-t border-border">
          <div className="text-center space-y-1">
            <p className="text-xs font-medium text-foreground">
              RGMCSE Compiler — Academic Coding & Laboratory Platform
            </p>
            <p className="text-[11px] text-muted-foreground">
              Rajeev Gandhi Memorial College of Engineering & Technology (Autonomous)
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}

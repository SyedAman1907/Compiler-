"use client";

import { ReactNode } from "react";

interface AuthLayoutProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
}

export function AuthLayout({ children, title, subtitle }: AuthLayoutProps) {
  const year = new Date().getFullYear();
  const academicYear = `${year}-${String((year + 1) % 100).padStart(2, "0")}`;

  return (
    <div className="relative min-h-screen flex items-center justify-center bg-background px-4 py-8 overflow-hidden">
      <picture className="pointer-events-none absolute inset-0 z-0">
        <source srcSet="/assets/campus/campus-1.webp" type="image/webp" />
        <img
          src="/assets/campus/campus-1.jpg"
          alt="RGMCET Campus"
          loading="eager"
          decoding="async"
          className="h-full w-full object-cover opacity-20"
        />
      </picture>
      <div className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-b from-[#F5F5F0]/85 via-[#F5F5F0]/80 to-[#F5F5F0]/92" />
      <div className="relative z-10 w-full max-w-[490px]">
        {/* Institutional Branded Header */}
        <header className="flex flex-col items-center gap-3 mb-6">
          <div className="w-full rounded-2xl border border-border bg-card/95 backdrop-blur-sm px-4 py-3 shadow-sm flex items-center justify-between gap-3">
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
              <p className="text-[10px] font-medium text-[#064E3B] mt-0.5">
                Code · Learn · Practice · Compete • AY {academicYear}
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

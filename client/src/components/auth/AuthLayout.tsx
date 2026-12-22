"use client";

import { ReactNode } from "react";
import { InstitutionalHeader } from "@/components/InstitutionalHeader";

interface AuthLayoutProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
}

export function AuthLayout({ children, title, subtitle }: AuthLayoutProps) {
  return (
    <div className="relative min-h-screen flex items-center justify-center bg-[#F5F5F0] px-4 py-8 overflow-hidden">
      <picture className="pointer-events-none absolute inset-0 z-0">
        <source srcSet="/assets/campus/campus-4.webp" type="image/webp" />
        <img
          src="/assets/campus/campus-4.jpg"
          alt="RGMCET Campus"
          loading="eager"
          decoding="async"
          className="h-full w-full object-cover object-center opacity-50"
        />
      </picture>
      <div className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-b from-[#F5F5F0]/55 via-[#F5F5F0]/35 to-[#F5F5F0]/65" />
      <div className="relative z-10 w-full max-w-[520px]">
        {/* Institutional Branded Header */}
        <header className="flex flex-col items-center gap-3 mb-5">
          <InstitutionalHeader />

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

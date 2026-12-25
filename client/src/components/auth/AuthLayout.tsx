"use client";

import { ReactNode } from "react";
import { InstitutionalHeader } from "@/components/InstitutionalHeader";
import { JavaTypewriterHero } from "@/components/JavaTypewriterHero";

interface AuthLayoutProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  onReplayIntro?: () => void;
}

export function AuthLayout({ children, title, subtitle, onReplayIntro }: AuthLayoutProps) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F3EADB] px-4 py-8">
      <div className="w-full max-w-5xl space-y-5">
        <header className="flex flex-col items-center gap-3">
          <InstitutionalHeader />
          {title && (
            <div className="text-center mt-1">
              <h1 className="text-xl font-bold text-[#2D493B] tracking-tight">{title}</h1>
              {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
            </div>
          )}
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="hidden lg:block lg:col-span-6 space-y-3">
            <div className="rounded-xl border border-[#2D493B]/20 bg-[#2D493B] p-5 text-white shadow-sm space-y-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200">
                  Academic Coding &amp; Laboratory Platform
                </p>
                <h2 className="text-lg font-bold mt-1">
                  Code · Learn · Practice · Compete
                </h2>
                <p className="text-xs text-emerald-50/85 mt-1">
                  Interactive E2B compiler, proctored laboratory assessments, automated records, and live institutional rankings.
                </p>
              </div>
              <JavaTypewriterHero />
            </div>
          </div>

          <main className="lg:col-span-6">{children}</main>
        </div>

        <footer className="mt-6 pt-4 border-t border-border text-center space-y-1">
          <p className="text-xs font-medium text-foreground">
            RGMCSE Compiler — Academic Coding &amp; Laboratory Platform
          </p>
          <p className="text-[11px] text-muted-foreground">
            Rajeev Gandhi Memorial College of Engineering &amp; Technology (Autonomous)
          </p>
          {onReplayIntro && (
            <button
              type="button"
              onClick={onReplayIntro}
              className="mt-1 inline-block text-[11px] font-semibold text-[#2D493B] underline-offset-4 hover:text-[#FF7F50] hover:underline"
            >
              Replay Welcome Animation
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

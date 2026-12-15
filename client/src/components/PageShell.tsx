"use client";

import { ReactNode } from "react";
import { PageHeader } from "@/components/PageHeader";

export function PageShell({ children, title, subtitle, actions }: { children: ReactNode; title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="space-y-4">
      <PageHeader title={title} subtitle={subtitle} actions={actions} />
      <div className="space-y-4">{children}</div>
    </div>
  );
}

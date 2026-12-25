import { useState } from "react";
import { PageShell } from "@/components/PageShell";
import { InternalMarksPage } from "@/pages/faculty/InternalMarksPage";
import { FacultySubmissions } from "@/pages/faculty/FacultySubmissions";

type MarksTab = "experiments" | "internal" | "published" | "history";

export function MarksManagementPage() {
  const [tab, setTab] = useState<MarksTab>("experiments");

  return (
    <PageShell
      title="Consolidated Marks Management"
      subtitle="Manage experiment marks, internal assessments (Criteria 1 + 2 + 3), published marks, and audit history"
    >
      <div className="flex flex-wrap gap-2 border-b border-border pb-3 mb-4">
        {(
          [
            { id: "experiments", label: "Experiment Marks Entry" },
            { id: "internal", label: "Internal Assessment" },
            { id: "published", label: "Published Marks" },
            { id: "history", label: "Marks History" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              tab === t.id
                ? "bg-[#2D493B] text-[#F3EADB]"
                : "border border-border bg-card text-foreground hover:bg-[#F3EADB]/50"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "internal" || tab === "published" ? (
        <InternalMarksPage />
      ) : (
        <FacultySubmissions />
      )}
    </PageShell>
  );
}

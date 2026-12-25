interface InstitutionalHeaderProps {
  compact?: boolean;
  className?: string;
}

export function InstitutionalHeader({
  compact = false,
  className = "",
}: InstitutionalHeaderProps) {
  return (
    <div
      data-testid="institutional-header"
      className={`w-full flex items-center justify-between gap-3 md:gap-5 px-3 md:px-6 ${
        compact
          ? "py-2.5 bg-card border-b border-border"
          : "py-4 rounded-xl border border-border bg-card shadow-sm"
      } ${className}`}
    >
      <img
        src="/assets/branding/rgmcet-logo.jpg"
        alt="RGMCET College Logo"
        width={68}
        height={68}
        loading="eager"
        decoding="async"
        className={`shrink-0 rounded-lg object-contain bg-white p-1 border border-border ${
          compact ? "h-12 w-12 md:h-16 md:w-16" : "h-14 w-14 md:h-18 md:w-18"
        }`}
      />

      <div className="flex-1 min-w-0 text-center space-y-0.5 text-[#2D493B] dark:text-[#F0F3EF]">
        <p
          className="font-bold tracking-tight leading-tight font-['Quicksand'] lg:whitespace-nowrap"
          style={{ fontSize: "clamp(15px, 1.55vw, 26px)" }}
        >
          RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING &amp; TECHNOLOGY
        </p>
        <p className="font-['Nunito'] text-[13px] md:text-[15px] font-medium leading-snug">
          (AUTONOMOUS) · NANDYAL – 518501
        </p>
        <p className="font-['Quicksand'] text-[16px] md:text-[20px] font-bold leading-snug">
          Department of Computer Science &amp; Engineering
        </p>
        <p className="font-['Nunito'] text-[13px] md:text-[15px] font-semibold leading-snug">
          RGMCSE Compiler — Academic Coding Platform
        </p>
      </div>

      <img
        src="/assets/branding/cse-logo.png"
        alt="CSE Department Logo"
        width={68}
        height={68}
        loading="eager"
        decoding="async"
        className={`shrink-0 rounded-lg object-contain bg-white p-1 border border-border ${
          compact ? "h-12 w-12 md:h-16 md:w-16" : "h-14 w-14 md:h-18 md:w-18"
        }`}
      />
    </div>
  );
}

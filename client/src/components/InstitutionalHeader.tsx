interface InstitutionalHeaderProps {
  compact?: boolean;
  className?: string;
}

export function InstitutionalHeader({
  compact = false,
  className = "",
}: InstitutionalHeaderProps) {
  if (compact) {
    return (
      <div className={`hidden lg:flex items-center gap-2 min-w-0 ${className}`}>
        <img
          src="/assets/branding/rgmcet-logo.jpg"
          alt="RGMCET College Logo"
          width={28}
          height={28}
          className="h-7 w-7 shrink-0 rounded object-contain bg-white p-0.5 border border-border"
        />
        <div className="min-w-0 leading-tight">
          <p className="text-[11px] font-bold tracking-tight text-[#064E3B] truncate">
            RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING &amp; TECHNOLOGY
          </p>
          <p className="text-[10px] text-muted-foreground truncate">
            (AUTONOMOUS) · NANDYAL – 518501 · DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING · Code · Learn · Practice · Compete
          </p>
        </div>
        <img
          src="/assets/branding/cse-logo.png"
          alt="CSE Department Logo"
          width={28}
          height={28}
          className="h-7 w-7 shrink-0 rounded object-contain bg-white p-0.5 border border-border"
        />
      </div>
    );
  }

  return (
    <div
      className={`w-full rounded-2xl border border-border bg-card/95 backdrop-blur-sm px-4 py-3 shadow-sm flex items-center justify-between gap-3 ${className}`}
    >
      <img
        src="/assets/branding/rgmcet-logo.jpg"
        alt="RGMCET College Logo"
        width={52}
        height={52}
        className="h-12 w-12 shrink-0 rounded-md object-contain bg-white p-0.5 border border-border"
      />
      <div className="text-center min-w-0">
        <p className="text-xs font-bold tracking-tight text-[#064E3B] leading-snug">
          RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING &amp; TECHNOLOGY
        </p>
        <p className="text-[10px] text-muted-foreground">
          (AUTONOMOUS) · NANDYAL – 518501, ANDHRA PRADESH, INDIA
        </p>
        <p className="text-[11px] font-semibold text-foreground mt-0.5">
          DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING
        </p>
        <p className="text-[11px] font-bold text-[#064E3B]">RGMCSE Compiler</p>
        <p className="text-[10px] font-medium text-[#F58220]">
          Code · Learn · Practice · Compete
        </p>
      </div>
      <img
        src="/assets/branding/cse-logo.png"
        alt="CSE Department Logo"
        width={52}
        height={52}
        className="h-12 w-12 shrink-0 rounded-md object-contain bg-white p-0.5 border border-border"
      />
    </div>
  );
}

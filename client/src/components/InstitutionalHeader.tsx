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
      <div className={`hidden lg:flex items-center gap-2.5 min-w-0 ${className}`}>
        <img
          src="/assets/branding/rgmcet-logo.jpg"
          alt="RGMCET College Logo"
          width={32}
          height={32}
          loading="eager"
          decoding="async"
          className="h-8 w-8 shrink-0 rounded object-contain bg-white p-0.5 border border-border"
        />
        <div className="min-w-0 leading-tight">
          <p className="text-[11px] font-bold tracking-tight text-[#2D493B] truncate font-['Quicksand']">
            RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING &amp; TECHNOLOGY
          </p>
          <p className="text-[10px] text-muted-foreground truncate">
            (AUTONOMOUS), NANDYAL – 518501, ANDHRA PRADESH · Department of Computer Science and Engineering · RGMCSE Compiler
          </p>
        </div>
        <img
          src="/assets/branding/cse-logo.png"
          alt="CSE Department Logo"
          width={32}
          height={32}
          loading="eager"
          decoding="async"
          className="h-8 w-8 shrink-0 rounded object-contain bg-white p-0.5 border border-border"
        />
      </div>
    );
  }

  return (
    <div
      className={`w-full rounded-xl border border-border bg-card px-4 py-3.5 shadow-sm flex items-center justify-between gap-3 ${className}`}
    >
      <img
        src="/assets/branding/rgmcet-logo.jpg"
        alt="RGMCET College Logo"
        width={60}
        height={60}
        loading="eager"
        decoding="async"
        className="h-14 w-14 shrink-0 rounded-md object-contain bg-white p-0.5 border border-border"
      />
      <div className="text-center min-w-0">
        <p className="text-xs sm:text-sm font-bold tracking-tight text-[#2D493B] leading-snug font-['Quicksand']">
          RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING &amp; TECHNOLOGY
        </p>
        <p className="text-[10px] sm:text-[11px] text-muted-foreground">
          (AUTONOMOUS), NANDYAL – 518501, ANDHRA PRADESH
        </p>
        <p className="text-[11px] sm:text-xs font-semibold text-foreground mt-0.5">
          Department of Computer Science and Engineering
        </p>
        <p className="text-xs font-bold text-[#FF7F50] mt-0.5 font-['Quicksand']">RGMCSE Compiler</p>
      </div>
      <img
        src="/assets/branding/cse-logo.png"
        alt="CSE Department Logo"
        width={60}
        height={60}
        loading="eager"
        decoding="async"
        className="h-14 w-14 shrink-0 rounded-md object-contain bg-white p-0.5 border border-border"
      />
    </div>
  );
}

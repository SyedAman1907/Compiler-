import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export function Breadcrumb({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <span key={`${item.label}-${idx}`} className="flex items-center gap-1.5 min-w-0">
            {idx > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />}
            {item.href && !isLast ? (
              <Link to={item.href} className="hover:text-foreground transition-colors truncate">
                {item.label}
              </Link>
            ) : (
              <span className={isLast ? "font-medium text-foreground truncate" : "truncate"}>
                {item.label}
              </span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

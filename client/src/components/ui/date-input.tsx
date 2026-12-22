import * as React from "react";
import { Calendar, Eye, EyeOff } from "lucide-react";
import { Input } from "./input";
import { cn } from "@/lib/utils";

export interface DateInputProps {
  id?: string;
  value: string; // DD/MM/YYYY or YYYY-MM-DD
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}

function isoToDmy(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function dmyToIso(dmy: string): string {
  const m = dmy.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return "";
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export function isValidCalendarDmy(dmy: string): { valid: boolean; reason?: string } {
  const m = dmy.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return { valid: false, reason: "Please enter Date of Birth in DD/MM/YYYY format." };
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1940) {
    return { valid: false, reason: "Please enter a valid calendar Date of Birth." };
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return { valid: false, reason: "Please enter a valid calendar Date of Birth." };
  }
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (dt.getTime() > todayUtc) {
    return { valid: false, reason: "Date of Birth cannot be in the future." };
  }
  return { valid: true };
}

/**
 * DateInput supports masked DD/MM/YYYY keyboard input (with slash auto-insertion),
 * optional visibility toggle, and a synchronized native date picker without browser autofill history.
 */
export function DateInput({
  id,
  value,
  onChange,
  placeholder = "DD/MM/YYYY",
  disabled,
  className,
  ...props
}: DateInputProps) {
  const hiddenPickerRef = React.useRef<HTMLInputElement>(null);
  const [visible, setVisible] = React.useState(false);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.replace(/[^\d/]/g, "");
    // Auto-insert slashes for DD/MM/YYYY convenience when typing digits
    if (raw.length === 2 && !raw.includes("/") && value.length < raw.length) {
      raw = raw + "/";
    } else if (raw.length === 5 && raw.split("/").length === 2 && value.length < raw.length) {
      raw = raw + "/";
    }
    if (raw.length <= 10) {
      onChange(raw);
    }
  };

  const handlePickerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.value) {
      onChange(isoToDmy(e.target.value));
    }
  };

  const openPicker = () => {
    const el = hiddenPickerRef.current;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      el.showPicker();
    } else {
      el.focus();
      el.click();
    }
  };

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className={cn("relative flex items-center", className)}>
      <Input
        id={id}
        name="rgmcse_student_dob_secret"
        type={visible ? "text" : "password"}
        inputMode="numeric"
        autoComplete="new-password"
        data-lpignore="true"
        data-form-type="other"
        value={value}
        onChange={handleTextChange}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={10}
        className="pr-16 h-11 font-mono"
        {...props}
      />
      <input
        ref={hiddenPickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
        max={todayIso}
        value={dmyToIso(value)}
        onChange={handlePickerChange}
        disabled={disabled}
        className="sr-only"
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        disabled={disabled}
        aria-label={visible ? "Hide Date of Birth" : "Show Date of Birth"}
        className="absolute right-9 p-1 text-muted-foreground hover:text-foreground rounded focus:outline-none focus:ring-2 focus:ring-ring"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled}
        aria-label="Open calendar date picker"
        className="absolute right-2.5 p-1 text-muted-foreground hover:text-foreground rounded focus:outline-none focus:ring-2 focus:ring-ring"
      >
        <Calendar className="h-4 w-4" />
      </button>
    </div>
  );
}

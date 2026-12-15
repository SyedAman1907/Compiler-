import * as React from "react";
import { Calendar } from "lucide-react";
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

/**
 * DateInput supports both DD/MM/YYYY keyboard input and native date picker.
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

  return (
    <div className={cn("relative flex items-center", className)}>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        value={value}
        onChange={handleTextChange}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={10}
        className="pr-10 h-11"
        {...props}
      />
      <input
        ref={hiddenPickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={dmyToIso(value)}
        onChange={handlePickerChange}
        disabled={disabled}
        className="sr-only"
      />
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

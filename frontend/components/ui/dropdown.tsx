"use client";
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

type Props = { label: ReactNode; ariaLabel?: string; align?: "left" | "right"; panelClassName?: string; children: ReactNode };

/** A button that opens a panel. Closes on Escape, on an outside click, and when something inside is chosen. */
export function Dropdown({ label, ariaLabel, align = "left", panelClassName = "", children }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => !root.current?.contains(event.target as Node) && setOpen(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="inline-flex h-10 items-center gap-1.5 rounded-control px-3 text-sm font-medium text-muted transition-colors hover:bg-brand-50 hover:text-brand-700 aria-expanded:text-brand-700"
      >
        {label}
        <ChevronDown className={`size-4 transition-transform duration-150 ease-out ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <div
          id={id}
          onClick={(event) => (event.target as Element).closest("a, button") && setOpen(false)}
          className={`enter absolute top-full z-40 mt-2 rounded-card border border-line bg-surface p-2 shadow-raised ${align === "left" ? "left-0 origin-top-left" : "right-0 origin-top-right"} ${panelClassName}`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

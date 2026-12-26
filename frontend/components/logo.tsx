import { BRAND } from "@/lib/site";

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <path d="M11 4h11a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H11z" fill="var(--color-accent-600)" opacity=".35" />
        <path d="M7 11a3 3 0 0 1 3-3h7l5 5v12a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3z" fill="var(--color-brand-600)" />
        <path d="M17 8l5 5h-3.5A1.5 1.5 0 0 1 17 11.500z" fill="#fff" opacity=".85" />
      </svg>
      {BRAND}
    </span>
  );
}

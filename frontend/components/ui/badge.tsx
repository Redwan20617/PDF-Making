import type { ReactNode } from "react";

const TONES = {
  live: "bg-success-50 text-success-700",
  soon: "bg-canvas text-muted ring-1 ring-line ring-inset",
  accent: "bg-accent-50 text-accent-600",
};

export function Badge({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>;
}

export const StatusBadge = ({ live }: { live: boolean }) => (live ? <Badge tone="live">Available</Badge> : <Badge tone="soon">Soon</Badge>);

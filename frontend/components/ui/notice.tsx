import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

const TONES = {
  info: { className: "bg-brand-50 text-brand-900", icon: Info },
  success: { className: "bg-success-50 text-success-700", icon: CircleCheck },
  warning: { className: "bg-warning-50 text-warning-700", icon: TriangleAlert },
  error: { className: "bg-danger-50 text-danger-700", icon: CircleAlert },
};
export type Tone = keyof typeof TONES;

/** An inline message that stays on the page. For brief confirmations use toast(). */
export function Notice({ tone = "info", children }: { tone?: Tone; children: ReactNode }) {
  const { className, icon: Icon } = TONES[tone];
  return (
    <div role={tone === "error" ? "alert" : undefined} className={`flex gap-3 rounded-control px-4 py-3 text-sm ${className}`}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

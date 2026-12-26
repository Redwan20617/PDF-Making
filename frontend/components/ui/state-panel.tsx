import { CircleAlert, CircleCheck, Inbox, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";

const STATES = {
  empty: { icon: Inbox, className: "bg-canvas text-muted" },
  loading: { icon: LoaderCircle, className: "bg-brand-50 text-brand-600 [&>svg]:animate-spin [&>svg]:[animation-duration:700ms]" },
  error: { icon: CircleAlert, className: "bg-danger-50 text-danger-700" },
  success: { icon: CircleCheck, className: "bg-success-50 text-success-700" },
};

/** Empty, loading, error and success states for a whole panel. */
export function StatePanel({ state, title, children }: { state: keyof typeof STATES; title: string; children?: ReactNode }) {
  const { icon: Icon, className } = STATES[state];
  return (
    <div role={state === "error" ? "alert" : "status"} className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <span className={`grid size-12 place-items-center rounded-full ${className}`}>
        <Icon className="size-6" aria-hidden />
      </span>
      <p className="text-lg font-semibold tracking-tight">{title}</p>
      {children && <div className="grid max-w-md justify-items-center gap-4 text-sm text-muted">{children}</div>}
    </div>
  );
}

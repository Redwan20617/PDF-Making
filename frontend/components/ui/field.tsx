import { useId, type ComponentProps, type ReactNode } from "react";

const CONTROL =
  "h-12 w-full rounded-control border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-muted disabled:opacity-50 aria-invalid:border-danger-700 sm:text-sm";

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {(error || hint) && (
        <p id={`${id}-note`} className={`text-sm ${error ? "text-danger-700" : "text-muted"}`}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

type Extra = { label: string; hint?: string; error?: string };

export function Input({ label, hint, error, ...props }: ComponentProps<"input"> & Extra) {
  const id = useId();
  return (
    <Field {...{ id, label, hint, error }}>
      <input id={id} className={CONTROL} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-note` : undefined} {...props} />
    </Field>
  );
}

export function Select({ label, hint, error, children, ...props }: ComponentProps<"select"> & Extra) {
  const id = useId();
  return (
    <Field {...{ id, label, hint, error }}>
      <select id={id} className={CONTROL} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-note` : undefined} {...props}>
        {children}
      </select>
    </Field>
  );
}

export function TextArea({ label, hint, error, ...props }: ComponentProps<"textarea"> & Extra) {
  const id = useId();
  return (
    <Field {...{ id, label, hint, error }}>
      <textarea id={id} className={`${CONTROL} h-auto py-2`} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-note` : undefined} {...props} />
    </Field>
  );
}

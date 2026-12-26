/** Only pass real progress. When it can't be measured, leave out `value` and say what is happening in `label`. */
export function Progress({ label, value, max = 1 }: { label: string; value?: number; max?: number }) {
  return (
    <div className="grid gap-2">
      <p className="truncate text-sm font-medium" aria-live="polite">
        {label}
      </p>
      <progress
        aria-label={label}
        value={value}
        max={max}
        className="h-2 w-full appearance-none overflow-hidden rounded-full bg-brand-100 [&::-moz-progress-bar]:bg-brand-600 [&::-webkit-progress-bar]:bg-brand-100 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-brand-600"
      />
    </div>
  );
}

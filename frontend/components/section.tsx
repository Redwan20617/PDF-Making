import type { ReactNode } from "react";

export function PageHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="grid max-w-2xl gap-3">
      <h1 className="text-3xl sm:text-4xl">{title}</h1>
      {children && <div className="text-lg text-pretty text-muted">{children}</div>}
    </div>
  );
}

export function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="container-page grid gap-8 pt-20 sm:pt-28">
      <div className="grid max-w-2xl gap-2">
        <h2 id={id} className="text-2xl sm:text-3xl">
          {title}
        </h2>
        {intro && <p className="text-pretty text-muted">{intro}</p>}
      </div>
      {children}
    </section>
  );
}

export function Faqs({ items }: { items: { q: string; a: string }[] }) {
  return (
    <div className="max-w-3xl divide-y divide-line rounded-card border border-line bg-surface shadow-card">
      {items.map(({ q, a }) => (
        <details key={q} className="group px-5">
          <summary className="flex min-h-14 items-center justify-between gap-4 py-3 font-medium marker:content-none [&::-webkit-details-marker]:hidden">
            {q}
            <span className="text-xl font-normal text-brand-600 transition-transform duration-150 ease-out group-open:rotate-45" aria-hidden>
              +
            </span>
          </summary>
          <p className="pb-5 text-pretty text-muted">{a}</p>
        </details>
      ))}
    </div>
  );
}

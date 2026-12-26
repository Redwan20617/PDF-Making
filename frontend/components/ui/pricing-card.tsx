import { Check } from "lucide-react";
import Link from "next/link";
import type { Plan } from "@/lib/plans";
import { StatusBadge } from "./badge";
import { buttonClass } from "./button";

export function PricingCard({ plan }: { plan: Plan }) {
  return (
    <article className={`flex flex-col gap-6 rounded-card border bg-surface p-6 shadow-card ${plan.available ? "border-brand-600" : "border-line"}`}>
      <div className="grid gap-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg">{plan.name}</h3>
          <StatusBadge live={plan.available} />
        </div>
        <p className="text-sm text-muted">{plan.audience}</p>
      </div>
      <ul className="grid flex-1 content-start gap-2.5 text-sm">
        {plan.features.map((feature) => (
          <li key={feature} className="flex gap-2.5">
            <Check className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden />
            {feature}
          </li>
        ))}
      </ul>
      {plan.available ? (
        <Link href="/tools" className={buttonClass()}>
          Use the tools
        </Link>
      ) : (
        <p className="flex h-10 items-center text-sm text-muted">Not on sale yet. Price to be announced.</p>
      )}
    </article>
  );
}

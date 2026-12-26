import type { Metadata } from "next";
import { PageHeading } from "@/components/section";
import { PricingCard } from "@/components/ui/pricing-card";
import { PLANS } from "@/lib/plans";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Everything that works today is free. Premium and Business plans are planned.",
  alternates: { canonical: "/pricing" },
};

export default function PricingPage() {
  return (
    <div className="container-page grid gap-10 pt-12">
      <PageHeading title="Pricing">Everything that works today is free. Paid plans will open when the tools in them are ready.</PageHeading>
      <div className="grid gap-4 md:grid-cols-3">
        {PLANS.map((plan) => (
          <PricingCard key={plan.name} plan={plan} />
        ))}
      </div>
    </div>
  );
}

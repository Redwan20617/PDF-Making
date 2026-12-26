import type { Metadata } from "next";
import { PageHeading } from "@/components/section";
import { Showcase } from "./showcase";

export const metadata: Metadata = { title: "Design system", robots: { index: false } };

export default function DesignSystemPage() {
  return (
    <div className="container-page grid gap-10 pt-12">
      <PageHeading title="Design system">Every shared component, for the people building this site.</PageHeading>
      <Showcase />
    </div>
  );
}

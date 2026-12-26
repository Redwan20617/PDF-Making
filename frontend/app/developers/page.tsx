import type { Metadata } from "next";
import { NotYet } from "@/components/not-yet";

export const metadata: Metadata = { title: "API for developers", robots: { index: false } };

export default function DevelopersPage() {
  return <NotYet title="The PDF API isn't open yet">We plan to offer the same operations as the website through an API, with keys, usage reports and documentation.</NotYet>;
}

import type { Metadata } from "next";
import { NotYet } from "@/components/not-yet";

export const metadata: Metadata = { title: "Log in", robots: { index: false } };

export default function LoginPage() {
  return <NotYet title="Accounts aren't open yet">You don&apos;t need one for the tools that work today. Accounts will arrive together with saved files and history.</NotYet>;
}

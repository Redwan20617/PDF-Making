import Link from "next/link";
import type { ReactNode } from "react";
import { PageHeading } from "./section";
import { StatusBadge } from "./ui/badge";
import { buttonClass } from "./ui/button";

/** For whole pages whose feature doesn't exist yet. */
export function NotYet({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="container-page grid justify-items-start gap-6 pt-16">
      <StatusBadge live={false} />
      <PageHeading title={title}>{children}</PageHeading>
      <Link href="/tools" className={buttonClass({ size: "lg" })}>
        Browse the tools
      </Link>
    </div>
  );
}

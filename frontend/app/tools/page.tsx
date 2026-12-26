import type { Metadata } from "next";
import { PageHeading } from "@/components/section";
import { ToolDirectory } from "@/components/tool-directory";
import { TOOLS } from "@/lib/tools";

export const metadata: Metadata = {
  title: "All PDF tools",
  description: "Browse every PDF tool by category, and see which ones are ready to use.",
  alternates: { canonical: "/tools" },
};

export default function ToolsPage() {
  const live = TOOLS.filter((tool) => tool.live).length;
  return (
    <div className="container-page grid gap-10 pt-12">
      <PageHeading title="All PDF tools">
        {live} of {TOOLS.length} tools {live === 1 ? "is" : "are"} ready to use. The rest are marked “Soon”.
      </PageHeading>
      <ToolDirectory />
    </div>
  );
}

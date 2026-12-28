import Link from "next/link";
import type { Tool } from "@/lib/tools";
import { Badge } from "./badge";
import { Opening } from "./opening";

/** `short` shows only the icon and the name, for a list of every tool. */
export function ToolCard({ tool, short }: { tool: Tool; short?: boolean }) {
  const Icon = tool.icon;
  return (
    <Link
      href={`/tools/${tool.slug}`}
      prefetch={false}
      title={short ? tool.description : undefined}
      className={`group flex h-full border border-line bg-surface shadow-card transition-[border-color,transform] duration-150 ease-out hover:border-brand-600 active:scale-[0.98] ${short ? "min-h-13 items-center gap-2.5 rounded-control px-2 py-1.5" : "items-start gap-3 rounded-card p-4"}`}
    >
      <span className={`grid shrink-0 place-items-center ${short ? "size-9 rounded-lg [&>svg]:size-4.5" : "size-10 rounded-control"} ${tool.live ? "bg-brand-600 text-white" : "bg-brand-50 text-brand-600"}`}>
        <Opening>
          <Icon className="size-5" aria-hidden />
        </Opening>
      </span>
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="flex flex-wrap items-center justify-between gap-x-2">
          <span className={`font-medium group-hover:text-brand-700 ${short ? "text-sm leading-tight" : ""}`}>{tool.name}</span>
          {!tool.live && <Badge tone="soon">Soon</Badge>}
        </span>
        {!short && <span className="text-sm text-muted">{tool.description}</span>}
      </span>
    </Link>
  );
}

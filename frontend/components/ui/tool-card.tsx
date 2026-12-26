import Link from "next/link";
import type { Tool } from "@/lib/tools";
import { StatusBadge } from "./badge";

export function ToolCard({ tool }: { tool: Tool }) {
  const Icon = tool.icon;
  return (
    <Link
      href={`/tools/${tool.slug}`}
      prefetch={!!tool.live}
      className="group flex h-full items-start gap-3 rounded-card border border-line bg-surface p-4 shadow-card transition-[border-color,transform] duration-150 ease-out hover:border-brand-600 active:scale-[0.99]"
    >
      <span className={`grid size-10 shrink-0 place-items-center rounded-control ${tool.live ? "bg-brand-600 text-white" : "bg-brand-50 text-brand-600"}`}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="flex items-start justify-between gap-2">
          <span className="font-medium group-hover:text-brand-700">{tool.name}</span>
          <StatusBadge live={!!tool.live} />
        </span>
        <span className="text-sm text-muted">{tool.description}</span>
      </span>
    </Link>
  );
}

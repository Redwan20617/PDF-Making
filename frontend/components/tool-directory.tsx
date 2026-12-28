"use client";
import { Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";
import { ToolCard } from "@/components/ui/tool-card";
import { plural } from "@/lib/format";
import { CATEGORIES, TOOLS } from "@/lib/tools";

/** Every tool, by category, with a search. `short` fits as many as possible on the screen. */
export function ToolDirectory({ short }: { short?: boolean }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  // A search looks through every category, whichever one is selected.
  const matches = TOOLS.filter((tool) => {
    if (words.length === 0) return category === "all" || tool.category === category;
    const text = `${tool.name} ${tool.description} ${tool.slug}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const groups = CATEGORIES.map((group) => ({ ...group, tools: matches.filter((tool) => tool.category === group.slug) })).filter((group) => group.tools.length);

  return (
    <div className={`grid ${short ? "gap-5" : "gap-8"}`}>
      <div className={`grid ${short ? "gap-3" : "gap-4"}`}>
        <label className="relative block max-w-xl">
          <span className="sr-only">Search tools</span>
          <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${TOOLS.length} tools, for example “merge” or “Bangla”`}
            className="h-12 w-full rounded-control border border-line-strong bg-surface pr-4 pl-12 text-base placeholder:text-muted"
          />
        </label>
        <div role="group" aria-label="Filter by category" className="-mx-5 flex gap-2 overflow-x-auto px-5 py-1 md:flex-wrap">
          {[{ slug: "all", name: "All tools" }, ...CATEGORIES].map(({ slug, name }) => (
            <button
              key={slug}
              aria-pressed={!words.length && category === slug}
              onClick={() => {
                setCategory(slug);
                setQuery("");
              }}
              className="h-10 shrink-0 rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-muted transition-colors hover:border-brand-600 hover:text-brand-700 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white"
            >
              {name}
            </button>
          ))}
        </div>
        <p aria-live="polite" className="sr-only">
          {plural(matches.length, "tool")} shown
        </p>
      </div>

      {groups.map((group) => (
        <section key={group.slug} aria-labelledby={`group-${group.slug}`} className={short ? "grid gap-2 lg:grid-cols-[8.5rem_1fr] lg:gap-4" : "grid gap-4"}>
          <div className={short ? "lg:pt-4" : "flex flex-wrap items-baseline justify-between gap-x-4"}>
            <h2 id={`group-${group.slug}`} className={short ? "text-base" : "text-lg"}>
              {group.name}
            </h2>
            {!short && (
              <Link href={`/tools/${group.slug}`} className="text-sm font-medium text-brand-600 hover:underline">
                About {group.name}
              </Link>
            )}
          </div>
          <ul className={short ? "grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5" : "grid gap-3 sm:grid-cols-2 lg:grid-cols-3"}>
            {group.tools.map((tool) => (
              <li key={tool.slug}>
                <ToolCard tool={tool} short={short} />
              </li>
            ))}
          </ul>
        </section>
      ))}

      {groups.length === 0 && (
        <StatePanel state="empty" title={`No tools match “${query}”`}>
          <Button variant="secondary" onClick={() => setQuery("")}>
            Clear search
          </Button>
        </StatePanel>
      )}
    </div>
  );
}

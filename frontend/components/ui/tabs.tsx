"use client";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

export function Tabs({ label, tabs }: { label: string; tabs: { name: string; content: ReactNode }[] }) {
  const [active, setActive] = useState(0);
  const id = useId();

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (active + step + tabs.length) % tabs.length;
    setActive(next);
    (event.currentTarget.children[next] as HTMLElement).focus();
  }

  return (
    <div>
      <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex gap-1 overflow-x-auto border-b border-line max-sm:-mx-5 max-sm:px-5">
        {tabs.map((tab, index) => (
          <button
            key={tab.name}
            role="tab"
            id={`${id}-tab-${index}`}
            aria-controls={`${id}-panel`}
            aria-selected={index === active}
            tabIndex={index === active ? 0 : -1}
            onClick={() => setActive(index)}
            className="-mb-px h-11 shrink-0 border-b-2 border-transparent px-3 text-sm font-medium text-muted transition-colors hover:text-ink aria-selected:border-brand-600 aria-selected:text-brand-700"
          >
            {tab.name}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${active}`} className="pt-8">
        {tabs[active].content}
      </div>
    </div>
  );
}

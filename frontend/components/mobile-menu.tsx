"use client";
import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonClass } from "./ui/button";

export function MobileMenu({ links }: { links: { name: string; href: string }[] }) {
  const [open, setOpen] = useState(false);
  const Icon = open ? X : Menu;
  return (
    <div className="lg:hidden" onKeyDown={(event) => event.key === "Escape" && setOpen(false)}>
      <Button variant="ghost" size="icon" aria-label="Menu" aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen(!open)}>
        <Icon className="size-5" aria-hidden />
      </Button>
      {open && (
        <nav
          id="mobile-menu"
          aria-label="Main"
          onClick={(event) => (event.target as Element).closest("a") && setOpen(false)}
          className="enter absolute inset-x-0 top-full grid max-h-[calc(100dvh-4rem)] gap-1 overflow-y-auto border-b border-line bg-surface p-4 shadow-raised"
        >
          {links.map(({ name, href }) => (
            <Link key={href} href={href} className="flex h-12 items-center rounded-control px-3 font-medium hover:bg-brand-50">
              {name}
            </Link>
          ))}
          <Link href="/tools" className={`${buttonClass({ size: "lg" })} mt-2`}>
            Get started
          </Link>
        </nav>
      )}
    </div>
  );
}

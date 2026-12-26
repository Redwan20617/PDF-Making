import { Check, Globe } from "lucide-react";
import Link from "next/link";
import { CATEGORIES, TOOLS } from "@/lib/tools";
import { BRAND } from "@/lib/site";
import { Logo } from "./logo";
import { MobileMenu } from "./mobile-menu";
import { Badge } from "./ui/badge";
import { buttonClass } from "./ui/button";
import { Dropdown } from "./ui/dropdown";

const LINKS = [
  { name: "AI Tools", href: "/tools/ai-pdf-tools" },
  { name: "PDF Editor", href: "/tools/pdf-editor" },
  { name: "Pricing", href: "/pricing" },
  { name: "API", href: "/developers" },
];

export function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <div className="container-page flex h-16 items-center gap-2">
        <Link href="/" aria-label={`${BRAND} home`} className="mr-3 flex rounded-control">
          <Logo />
        </Link>

        <nav aria-label="Main" className="hidden items-center lg:flex">
          <Dropdown label="Tools" panelClassName="w-[36rem]">
            <ul className="grid grid-cols-2">
              {CATEGORIES.map(({ slug, name, description, icon: Icon }) => (
                <li key={slug}>
                  <Link href={`/tools/${slug}`} className="flex gap-3 rounded-control p-3 transition-colors hover:bg-brand-50">
                    <Icon className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden />
                    <span className="grid">
                      <span className="text-sm font-medium">{name}</span>
                      <span className="text-sm text-muted">{description}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link href="/tools" className="mt-2 block rounded-control bg-canvas px-3 py-2.5 text-center text-sm font-medium text-brand-600 hover:bg-brand-50">
              Browse all {TOOLS.length} tools
            </Link>
          </Dropdown>
          {LINKS.map(({ name, href }) => (
            <Link key={href} href={href} className={buttonClass({ variant: "ghost" })}>
              {name}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <Dropdown
            align="right"
            ariaLabel="Language: English"
            panelClassName="w-56"
            label={
              <>
                <Globe className="size-4" aria-hidden />
                <span className="hidden sm:inline">EN</span>
              </>
            }
          >
            <ul className="text-sm">
              <li className="flex items-center justify-between rounded-control px-3 py-2.5 font-medium">
                English
                <Check className="size-4 text-brand-600" aria-label="Selected" />
              </li>
              <li className="flex items-center justify-between rounded-control px-3 py-2.5 text-muted">
                <span lang="bn">বাংলা</span>
                <Badge tone="soon">Soon</Badge>
              </li>
            </ul>
          </Dropdown>
          <Link href="/login" className={`${buttonClass({ variant: "ghost" })} max-sm:hidden`}>
            Log in
          </Link>
          <Link href="/tools" className={`${buttonClass()} max-sm:hidden`}>
            Get started
          </Link>
          <MobileMenu links={[{ name: "Home", href: "/" }, { name: "All tools", href: "/tools" }, ...LINKS, { name: "Log in", href: "/login" }]} />
        </div>
      </div>
    </header>
  );
}

import { Globe } from "lucide-react";
import Link from "next/link";
import { CATEGORIES, TOOLS } from "@/lib/tools";
import { BANGLA, BRAND } from "@/lib/site";
import { LanguageLinks } from "./language-links";
import { Logo } from "./logo";
import { MobileMenu } from "./mobile-menu";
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
            ariaLabel={BANGLA ? "ভাষা: বাংলা" : "Language: English"}
            panelClassName="w-44"
            label={
              <>
                <Globe className="size-4" aria-hidden />
                <span className="hidden sm:inline">{BANGLA ? "বাংলা" : "English"}</span>
              </>
            }
          >
            <LanguageLinks />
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

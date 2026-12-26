import Link from "next/link";
import { BRAND } from "@/lib/site";
import { Logo } from "./logo";
import { Badge } from "./ui/badge";

// Entries without an address don't exist yet, so they are shown as text rather than as dead links.
const COLUMNS: { title: string; items: { name: string; href?: string }[] }[] = [
  {
    title: "Product",
    items: [
      { name: "Pricing", href: "/pricing" },
      { name: "PDF Editor", href: "/tools/pdf-editor" },
      { name: "Developers", href: "/developers" },
      { name: "Log in", href: "/login" },
    ],
  },
  {
    title: "Tools",
    items: [
      { name: "All tools", href: "/tools" },
      { name: "Merge PDF", href: "/tools/merge-pdf" },
      { name: "Convert PDF", href: "/tools/convert-pdf" },
      { name: "OCR & Extraction", href: "/tools/ocr-and-extraction" },
    ],
  },
  {
    title: "AI features",
    items: [
      { name: "AI PDF Tools", href: "/tools/ai-pdf-tools" },
      { name: "Chat with PDF", href: "/tools/chat-with-pdf" },
      { name: "Summarize PDF", href: "/tools/summarize-pdf" },
      { name: "Translate PDF", href: "/tools/translate-pdf" },
    ],
  },
  {
    title: "Company",
    items: [{ name: "Privacy", href: "/privacy" }, { name: "Terms of Service" }, { name: "Help Center" }, { name: "Contact" }],
  },
];

export function Footer() {
  return (
    <footer className="mt-24 border-t border-line bg-surface">
      <div className="container-page grid gap-10 py-14 md:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div className="grid content-start gap-3">
          <Logo />
          <p className="max-w-xs text-sm text-muted">PDF tools for everyday document work, in development.</p>
        </div>
        <div className="grid grid-cols-2 gap-8 md:contents">
          {COLUMNS.map(({ title, items }) => (
            <nav key={title} aria-label={title}>
              <p className="mb-3 text-sm font-semibold">{title}</p>
              <ul className="grid gap-2.5 text-sm text-muted">
                {items.map(({ name, href }) => (
                  <li key={name}>
                    {href ? (
                      <Link href={href} className="hover:text-brand-700 hover:underline">
                        {name}
                      </Link>
                    ) : (
                      <span className="flex flex-wrap items-center gap-2">
                        {name} <Badge tone="soon">Soon</Badge>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>
      <p className="border-t border-line py-6 text-center text-sm text-muted">© 2026 {BRAND}</p>
    </footer>
  );
}

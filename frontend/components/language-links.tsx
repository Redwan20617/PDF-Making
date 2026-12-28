"use client";
import { Check } from "lucide-react";
import { usePathname } from "next/navigation";
import { BANGLA, BASE_PATH } from "@/lib/site";

/** The same page in each language. These are two builds, so a click loads the page anew. */
export function LanguageLinks() {
  const path = usePathname();
  return (
    <ul className="text-sm">
      {([["en", "English", "", !BANGLA], ["bn", "বাংলা", "/bn", BANGLA]] as const).map(([lang, name, below, here]) => (
        <li key={lang}>
          <a href={`${BASE_PATH}${below}${path}`} lang={lang} hrefLang={lang} aria-current={here || undefined} className="flex h-11 items-center justify-between rounded-control px-3 font-medium transition-colors hover:bg-brand-50">
            {name}
            {here && <Check className="size-4 text-brand-600" aria-hidden />}
          </a>
        </li>
      ))}
    </ul>
  );
}

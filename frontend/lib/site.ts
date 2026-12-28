// The brand name lives only here, so renaming the product is a one-line change.
export const BRAND = "Potro";
export const TAGLINE = "Everything You Need to Work Smarter with PDFs.";
/** Where the English site starts. */
export const HOME = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
/** The Bangla site is a second build of the same code, below /bn. See scripts/bangla.cjs. */
export const BANGLA = process.env.SITE_LANGUAGE === "bn";
export const SITE_URL = BANGLA ? `${HOME}/bn` : HOME;
/** "/PDF-Making" when the site isn't at the top of its address, as on GitHub Pages. Next.js adds it to links, but not to our own files, which both languages share. */
export const BASE_PATH = new URL(HOME).pathname.replace(/\/$/, "");

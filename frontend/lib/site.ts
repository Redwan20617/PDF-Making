// The brand name lives only here, so renaming the product is a one-line change.
export const BRAND = "Potro";
export const TAGLINE = "Everything You Need to Work Smarter with PDFs.";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
/** "/PDF-Making" when the site isn't at the top of its address, as on GitHub Pages. Next.js adds it to links, but not to our own files. */
export const BASE_PATH = new URL(SITE_URL).pathname.replace(/\/$/, "");

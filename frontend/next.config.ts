import { readFileSync } from "node:fs";
import type { NextConfig } from "next";
import { BANGLA, BASE_PATH } from "./lib/site";

// connect-src 'self' means a page cannot send a visitor's document to another site.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  basePath: BANGLA ? `${BASE_PATH}/bn` : BASE_PATH,
  // Without our server, the site is built as plain files in out/, which a free host can hold. See docs/GO_LIVE.md.
  ...(process.env.API_URL && !BANGLA ? { pageExtensions: ["tsx", "ts", "server.ts"] } : { output: "export", ...(BANGLA && { distDir: ".next-bn" }) }),
  // Tools that need our server appear only when the site knows its address. See backend/README.md.
  env: {
    SITE_LANGUAGE: BANGLA ? "bn" : "",
    BANGLA_WORDS: BANGLA ? readFileSync("bangla/while-running.json", "utf8") : "",
    SERVER_TOOLS: process.env.API_URL ? "yes" : "",
    // For a host that can't send the headers below, such as GitHub Pages. Browsers don't accept frame-ancestors in a page.
    PAGE_CSP: process.env.API_URL ? "" : csp.replace("; frame-ancestors 'none'", ""),
  },
  turbopack: {
    // The usual build of PDF.js stops without a message in browsers from before 2026. This one brings what they lack.
    resolveAlias: { "pdfjs-dist": "pdfjs-dist/legacy/build/pdf.mjs" },
    rules: {
      ...(BANGLA && { "*.{ts,tsx}": { condition: { not: "foreign" }, loaders: ["./scripts/bangla.cjs"] } }),
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  typescript: { ignoreBuildErrors: BANGLA }, // the English build has checked the same code
  // Our own server finds the Bangla pages in public/bn. Hosts for plain files leave out .html by themselves. See scripts/build.mjs.
  ...(process.env.API_URL && !BANGLA && {
    rewrites: async () => [
      { source: "/bn", destination: "/bn/index.html" },
      { source: "/bn/:path*", destination: "/bn/:path*.html" },
    ],
  }),
  async headers() {
    return [
      { source: "/bn/_next/static/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Strict-Transport-Security", value: "max-age=31536000" }, // browsers ignore it without HTTPS
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;

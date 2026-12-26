// Next.js can't send the headers from next.config.ts when the site is built as plain files. Cloudflare reads them from out/_headers.
import { readFileSync, writeFileSync } from "node:fs";

if (!process.env.API_URL) {
  const [{ headers }] = JSON.parse(readFileSync(".next/routes-manifest.json", "utf8")).headers;
  if (!headers.some(({ key }) => key === "Content-Security-Policy")) throw new Error("The security headers are missing.");
  const lines = headers.map(({ key, value }) => `  ${key}: ${value}\n`).join("");
  writeFileSync("out/_headers", `/*\n${lines}/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable\n`);
}

// Builds the site twice: in Bangla, as plain files, then in English. The Bangla pages go below /bn. Both use the same files from public/.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

const remove = (path) => rmSync(path, { recursive: true, force: true });
const next = (env) => execFileSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], { stdio: "inherit", env: { ...process.env, ...env } });

remove("public/bn");
remove(".next-bn");
next({ SITE_LANGUAGE: "bn" });
next({ SITE_LANGUAGE: "" }); // the last one, because Next.js starts from what it leaves in .next/
for (const name of [...readdirSync("public"), "sitemap.xml", "robots.txt"]) remove(`.next-bn/${name}`);
renameSync(".next-bn", process.env.API_URL ? "public/bn" : "out/bn");

// Next.js can't send the headers from next.config.ts when the site is built as plain files. Cloudflare reads them from out/_headers.
if (!process.env.API_URL) {
  const rule = JSON.parse(readFileSync(".next/routes-manifest.json", "utf8")).headers.find(({ headers }) => headers.some(({ key }) => key === "Content-Security-Policy"));
  if (!rule) throw new Error("The security headers are missing.");
  const lines = rule.headers.map(({ key, value }) => `  ${key}: ${value}\n`).join("");
  const kept = ["", "/bn"].map((below) => `${below}/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable\n`).join("");
  writeFileSync("out/_headers", `/*\n${lines}${kept}`);
}

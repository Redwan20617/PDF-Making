import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { CATEGORIES, TOOLS, toolsIn } from "@/lib/tools";

export const dynamic = "force-static"; // needed when the site is built as plain files

export default function sitemap(): MetadataRoute.Sitemap {
  const live = [...CATEGORIES.filter(({ slug }) => toolsIn(slug).some((tool) => tool.live)), ...TOOLS.filter((tool) => tool.live)];
  return ["", "/tools", "/pricing", "/privacy", ...live.map(({ slug }) => `/tools/${slug}`)].map((path) => ({ url: SITE_URL + path }));
}

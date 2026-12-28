import type { MetadataRoute } from "next";
import { HOME } from "@/lib/site";
import { CATEGORIES, TOOLS, toolsIn } from "@/lib/tools";

export const dynamic = "force-static"; // needed when the site is built as plain files

export default function sitemap(): MetadataRoute.Sitemap {
  const live = [...CATEGORIES.filter(({ slug }) => toolsIn(slug).some((tool) => tool.live)), ...TOOLS.filter((tool) => tool.live)];
  return ["", "/tools", "/pricing", "/privacy", ...live.map(({ slug }) => `/tools/${slug}`)].flatMap((path) => {
    const languages = { en: HOME + path, bn: `${HOME}/bn${path}` };
    return Object.values(languages).map((url) => ({ url, alternates: { languages } }));
  });
}

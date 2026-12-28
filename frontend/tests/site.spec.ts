import { expect, test } from "./fixtures";
import { LIVE } from "@/lib/live-tools";
import { CATEGORIES, TOOLS, toolBySlug } from "@/lib/tools";

const PAGES = ["/", "/tools", "/tools/merge-pdf", "/tools/organize-pdf", "/tools/ocr-pdf", "/pricing", "/privacy", "/developers", "/login"];

test("the catalogue has unique addresses and no broken references", () => {
  const slugs = [...TOOLS, ...CATEGORIES].map(({ slug }) => slug);
  expect(new Set(slugs).size).toBe(slugs.length);
  for (const slug of [...Object.keys(LIVE), ...TOOLS.flatMap((tool) => tool.live?.related ?? [])]) expect(toolBySlug(slug), slug).toBeTruthy();
  for (const tool of TOOLS) expect(CATEGORIES.some(({ slug }) => slug === tool.category), tool.slug).toBe(true);
});

test("every internal link leads somewhere", async ({ page, request }) => {
  const links = new Set<string>();
  for (const path of PAGES) {
    await page.goto(path);
    for (const href of await page.locator("a[href^='/']").evaluateAll((all) => all.map((a) => a.getAttribute("href")!))) links.add(href);
  }
  expect(links.size).toBeGreaterThan(TOOLS.length);
  await Promise.all([...links].map(async (href) => expect((await request.get(href)).status(), href).toBe(200)));
  expect((await request.get("/tools/not-a-tool")).status()).toBe(404);
});

test("pages fit the screen and log no errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator("h1")).toHaveCount(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBe(0);
  }
  expect(errors).toEqual([]);
});

test("search looks through every category", async ({ page }) => {
  await page.goto("/");
  const search = page.getByRole("searchbox", { name: "Search tools" });
  await search.fill("bangla");
  await expect(page.getByRole("link", { name: /^Bangla OCR/ })).toBeVisible();
  await search.fill("zzzz");
  await expect(page.getByText("No tools match “zzzz”")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toHaveValue("");
});

test("the homepage starts with every tool, and suggests only ones that work", async ({ page }) => {
  await page.goto("/");
  const cards = page.locator("main section[aria-labelledby^=group-] li");
  await expect(cards).toHaveCount(TOOLS.length);
  await expect(cards.getByText("Soon")).toHaveCount(TOOLS.filter((tool) => !tool.live).length);
  await expect(cards.first()).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "PDF Forms" }).click();
  await expect(cards).toHaveCount(TOOLS.filter((tool) => tool.category === "pdf-forms").length);
  const uses = page.locator("section", { has: page.locator("#use-cases") });
  for (const tab of await uses.getByRole("tab").all()) {
    await tab.click();
    await expect(uses.getByRole("listitem")).toHaveCount(3);
    await expect(uses.getByText("Soon")).toHaveCount(0);
  }
});

test("live tools work and unfinished tools say so", async ({ page }) => {
  test.slow(); // opens every tool
  await page.goto("/sitemap.xml");
  const sitemap = await page.content();
  for (const tool of TOOLS.filter((item) => item.live || item.category === "ai-pdf-tools")) {
    await page.goto(`/tools/${tool.slug}`);
    await expect(page.locator("main input[type=file]")).toHaveCount(tool.live ? 1 : 0);
    await expect(page.locator("meta[name=robots]")).toHaveCount(tool.live ? 0 : 1);
    await expect(page.getByText("isn't ready yet")).toHaveCount(tool.live ? 0 : 1);
    expect(sitemap.includes(`/tools/${tool.slug}<`), tool.slug).toBe(!!tool.live);
  }
});

test("the menu opens, closes with Escape and navigates", async ({ page, isMobile }) => {
  await page.goto("/");
  const name = isMobile ? "Menu" : "Tools";
  const button = page.getByRole("banner").getByRole("button", { name, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await button.click();
  await page.getByRole("banner").getByRole("link", { name: isMobile ? "All tools" : /^Browse all/ }).click();
  await expect(page).toHaveURL(/\/tools$/);
  await expect(button).toHaveAttribute("aria-expanded", "false");
});

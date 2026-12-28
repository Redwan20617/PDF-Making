import { act, choose, expect, makePdf, test } from "./fixtures";

const CODE = /_next\/static\/chunks\/.*\.js/;

test("what a visitor presses or chooses while the page is still loading isn't lost", async ({ page, isMobile }) => {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  await page.route(CODE, async (route) => {
    await arrived;
    await route.continue();
  });
  await page.goto("/tools/merge-pdf", { waitUntil: "commit" });
  const picker = page.waitForEvent("filechooser");
  await page.getByText("Choose files", { exact: true }).click();
  await (await picker).setFiles([await makePdf("a.pdf", { pages: 1, width: 210 }), await makePdf("b.pdf", { pages: 1, width: 220 })]);
  const menu = page.getByRole("banner").getByRole("button", { name: isMobile ? "Menu" : "Tools", exact: true });
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  arrive();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("2 files · 2 pages")).toBeVisible();
});

test("a page that loses some of its code on the way loads itself again", async ({ page, isMobile }) => {
  let lost = 0;
  await page.route(CODE, (route) => (lost++ < 3 ? route.abort() : route.continue()));
  await page.goto("/", { waitUntil: "commit" });
  await expect(async () => {
    await page.getByRole("banner").getByRole("button", { name: isMobile ? "Menu" : "Tools", exact: true }).click();
    await expect(page.getByRole("banner").getByRole("link", { name: isMobile ? "All tools" : /^Browse all/ })).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(page.getByText("so its buttons don't work")).toBeHidden();
});

test("a page whose code can't be loaded says so, and doesn't keep loading", async ({ page }) => {
  await page.route(CODE, (route) => route.abort());
  let loads = 0;
  page.on("domcontentloaded", () => loads++);
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.getByText("so its buttons don't work")).toBeVisible();
  await page.waitForTimeout(1000);
  expect(loads).toBeLessThanOrEqual(2);
});

test("a message doesn't cover the main button", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  const notes = { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") };
  const file = await makePdf("a.pdf", { pages: 1, width: 210 });
  await choose(page, [...Array.from({ length: 9 }, (_, i) => ({ ...file, name: `${i}.pdf` })), notes]); // so many that the button sticks to the bottom of the screen
  await expect(page.getByText("1 file skipped.")).toBeVisible();
  const onTop = page.getByRole("button", { name: "Merge 9 files" }).evaluate((button) => {
    const { x, y, width, height } = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  });
  expect(await onTop).toBe(true);
  await expect(page.getByText("1 file skipped.")).toBeVisible(); // still there, so it was a fair test
});

test("a tool that can't load its other half doesn't blame the file", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  await choose(page, [await makePdf("a.pdf", { pages: 1, width: 210 }), await makePdf("b.pdf", { pages: 1, width: 220 })]);
  await expect(page.getByText("2 files · 2 pages")).toBeVisible();
  await page.route(CODE, (route) => route.fulfill({ status: 404 })); // as after a new version of the site
  await act(page, "Merge 2 files");
  await expect(page.getByText("A part of this tool couldn't be loaded.")).toBeVisible();
});

for (const part of ["fonts/", "harfbuzz.wasm", "harfbuzz-subset.wasm"])
  test(`nor does one that can't load ${part}`, async ({ page }) => {
    await page.goto("/tools/html-to-pdf");
    await choose(page, { name: "a.html", mimeType: "text/html", buffer: Buffer.from("<p>Hello</p>") });
    await page.route(`**/*${part}*`, (route) => route.fulfill({ status: 503 })); // a server that's busy for a moment
    await act(page, "Make PDF");
    await expect(page.getByText("A part of this tool couldn't be loaded.")).toBeVisible();
  });

const WITHOUT = `for (const [from, names] of [[Map.prototype, ["getOrInsert", "getOrInsertComputed"]], [WeakMap.prototype, ["getOrInsert", "getOrInsertComputed"]], [Math, ["sumPrecise"]],
  [Uint8Array.prototype, ["toHex", "toBase64", "setFromBase64"]], [Uint8Array, ["fromHex", "fromBase64"]], [Promise, ["try"]], [URL, ["parse"]],
  [Set.prototype, ["union", "intersection", "difference", "isSubsetOf", "isSupersetOf", "isDisjointFrom"]], [Iterator.prototype, ["map", "filter", "some", "toArray"]], [globalThis, ["Iterator"]]]) for (const name of names) delete from[name];`;

test("tools work in browsers from early 2024", async ({ page }) => {
  await page.addInitScript(WITHOUT);
  await page.route(/pdf\.worker.*\.mjs/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${WITHOUT}\n${await response.text()}` });
  });
  await page.goto("/tools/pdf-to-jpg");
  await choose(page, await makePdf("a.pdf", { pages: 2, width: 210 }));
  await expect(page.locator("main img")).toHaveCount(2);
  expect(await page.evaluate(() => "try" in Promise)).toBe(true); // the site brought its own
});

test("older browsers are told that they're too old", async ({ page }) => {
  await page.addInitScript("delete Promise.withResolvers");
  await page.goto("/tools/pdf-to-text");
  await choose(page, await makePdf("a.pdf", { pages: 2, width: 210 }));
  await expect(page.getByText("This browser is too old for this tool.")).toBeVisible();
});

test("Firefox 121 is told that it's too old, instead of showing blank pages", async ({ page }) => {
  await page.addInitScript("delete ArrayBuffer.prototype.transferToFixedLength");
  await page.goto("/tools/split-pdf"); // works without PDF.js, apart from its pictures of the pages
  await choose(page, await makePdf("a.pdf", { pages: 2, width: 210 }));
  await expect(page.getByText("This browser is too old for this tool.")).toBeVisible();
});

import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { changeItem, chosenIn, commit, gather, redo, removedIn, removeSelected, settle, start, undo, type State } from "@/lib/editing-state";
import { aligned, fromLine, type ImageItem, type Item, type Letter, type Line, type Look, type ShapeItem, type TextItem } from "@/lib/editor";
import { bodyOf, type Bands } from "@/lib/body";
import { find } from "@/lib/find";
import { under, type Flow } from "@/lib/flow";
import { makesSense, spoken } from "@/lib/pdf/bangla";
import { findShows, readContents, withoutShows, writeContents } from "@/lib/pdf/content";
import { changeContents, partsOf, picturesOf } from "@/lib/pdf/page-pictures";
import { paragraphsOf } from "@/lib/pdf/paragraphs";
import { flowing, itemsOf, layersOf, placing, spread } from "@/lib/spread";
import { cursorAt, layOut, nearestTo, retyped } from "@/lib/type";
import { expect, test } from "./fixtures";

// Texts are measured on a canvas. Here, every letter is half as wide as it's high.
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ({ measureText: (text: string) => ({ width: text.length * 50 }) }) }) } });

const letters = (text: string) => [...text].map((char) => ({ text: char }));
const ascii = (text: string) => new TextEncoder().encode(text);

test("finds the pictures of a page, and changes them where they're drawn", async () => {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const image = () => context.register(context.stream("", { Type: "XObject", Subtype: "Image", Width: 1, Height: 1 }));
  const drawing = context.register(context.stream("0 0 9 9 re f", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 50, 20], Matrix: [2, 0, 0, 2, 0, 0], Resources: {} }));
  const list = context.register(context.obj({ XObject: { Back: image(), Logo: image(), Art: drawing } }));
  const commands = [
    "q 600 0 0 800 0 0 cm /Back Do Q", // under everything
    "/Figure <</MCID 1>> BDC q 1 0 0 -1 0 800 cm 100 100 80 60 re W n q 120 0 0 -60 90 160 cm /Logo Do Q EMC Q", // upside down and cut off, with its mark across the block
    "q 1 0 0 1 300 400 cm /Art Do 10 0 0 10 200 0 cm BI /W 1 /H 1 /BPC 8 /CS /G ID x EI Q",
    "q 5 0 0 5 9 9 cm /Logo Do Q", // too small to choose
  ].join("\n");
  const make = () => {
    const page = doc.addPage([600, 800]);
    page.node.set(PDFName.of("Resources"), list);
    writeContents(page, ascii(commands));
    return page;
  };
  const page = make();
  const found = picturesOf(page);
  expect(found).toEqual([
    { n: 0, box: { x: 0, y: 0, w: 600, h: 800 } },
    { n: 1, box: { x: 100, y: 100, w: 80, h: 60 } },
    { n: 2, box: { x: 300, y: 360, w: 100, h: 40 } },
    { n: 3, box: { x: 500, y: 390, w: 10, h: 10 } },
  ]);

  // Moved and made half as large. The rest stays as it was, and in its order.
  const base = { id: 1, sheet: 1, turn: 0, kind: "image" as const };
  await changeContents(page, { pictures: [{ n: 1, items: [{ ...base, x: 20, y: 30, w: 40, h: 30, was: found[1] }] }] });
  expect(picturesOf(page)).toEqual(found.with(1, { n: 1, box: { x: 20, y: 30, w: 40, h: 30 } }));
  const said = new TextDecoder().decode(readContents(page));
  for (const part of commands.split("\n").with(1, "q 1 0 0 -1 0 800 cm 100 100 80 60 re W n q 120 0 0 -60 90 160 cm /Logo Do Q EMC Q")) expect(said).toContain(part);

  // Deleted: what says where the figure ends stays, and the picture leaves this page's list, but not that of others.
  const [other, names] = [make(), (one: typeof page) => one.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict).keys().map(String)];
  await changeContents(page, { pictures: [{ n: 1, items: [] }, { n: 4, items: [] }, { n: 2, items: [] }] });
  expect(picturesOf(page).map(({ box }) => box)).toEqual([found[0].box, found[3].box]);
  expect(new TextDecoder().decode(readContents(page))).toMatch(/BDC\s+EMC/);
  expect(names(page)).toEqual(["/Back"]);
  expect(names(other)).toEqual(["/Back", "/Logo", "/Art"]);
});

test("search ignores case, accents' storage, hidden marks and line breaks", () => {
  expect(find(letters("Total amount total"), "TOTAL")).toEqual([[0, 4], [13, 17]]);
  expect(find(letters("over  the\nlazy"), "the lazy")).toEqual([[6, 13]]);
  expect(find(letters("Cafe\u0301"), "caf\u00e9")).toHaveLength(1);
  expect(find([{ text: "of" }, { text: "\ufb01" }, { text: "ce" }], "fic")).toEqual([[1, 2]]); // letters joined in one shape
  expect(find(letters("মন্ত্রণালয়"), "মন্ত্রণালয়")).toHaveLength(1); // stored with one mark or two
  expect(find(letters("words"), "  ")).toEqual([]);
});

test("finds the text commands of a page, whatever stands between them", async () => {
  const { context } = await PDFDocument.create();
  const contents = ascii(String.raw`% (not text) Tj
q /F1 12 Tf BT (a \) \(b\) (c)) Tj ET Q
BI /W 1 /H 1 ID (x) Tj EI
/Span <</ActualText (real) /A [1 (]) 2]>> BDC [<4142> -20 (C)] TJ EMC
/F2 9 Tf 1 2 (last) "
(unfinished`);
  const shows = findShows(contents, context);
  const read = (codes: Uint8Array) => new TextDecoder().decode(codes);
  expect(shows.map(({ operator, codes, font, actual }) => [operator, read(codes), font, actual?.text])).toEqual([
    ["Tj", "a ) (b) (c)", "F1", undefined],
    ["TJ", "ABC", undefined, "real"],
    ['"', "last", "F2", undefined],
  ]);

  // What's taken out leaves a gap, so that the next words stay in place. Its text for other readers goes too.
  const left = new TextDecoder().decode(withoutShows(contents, context, new Map([[1, 500], [2, 100]])));
  expect(left).toContain("[-500.00] TJ EMC");
  expect(left).toContain("1 Tw 2 Tc T* [-100.00] TJ");
  expect(left).toContain(String.raw`(a \) \(b\) (c)) Tj`);
  for (const gone of ["real", "4142", "last"]) expect(left).not.toContain(gone);
});

/** Words in a font of ten points where every letter is half as wide as it's high. Each row is a text of its own, and the places count in tens of points. */
function wordsOf(rows: string[], { places, ...more }: { places?: number[] } & Partial<TextItem> = {}): TextItem {
  const text = rows.join("");
  const known = new Map([...text].map((char): [string, Letter] => [char, { char, code: char.codePointAt(0)!, width: 0.5, space: char === " " }]));
  const look: Look = { font: "f", css: {}, name: "F", bytes: 1, known, size: 10, stretch: 1, slant: 0, thick: 0, color: "#000000", family: "sans", bold: false, italic: false };
  let from = 0;
  const { align = "left", width = 50 } = more;
  const line: Line = {
    text, look, align, width, shows: [0], x: 0, y: 0, space: 5, leading: 1.2,
    letters: [...text].map((char, i) => ({ ...known.get(char)!, look, x: (places?.[i] ?? i * 0.5) * 10, width: 5, drop: 0, from: i, to: i + 1 })),
    rows: rows.map((row, i) => ({ from, to: (from += row.length), x: 0, step: i && 12 })),
  };
  return { id: 1, sheet: 1, turn: 0, kind: "text", x: 0, y: 0, text, size: 10, color: "#000000", family: "own", bold: false, italic: false, align, leading: 1.2, width: rows.length > 1 ? width : undefined, line, ...more };
}
const lettersOf = (item: TextItem, text: string) => retyped(item, text).line!.letters;
const placed = (item: TextItem, text: string) => lettersOf(item, text).map(({ char, x }) => `${char}${x / 10}`).join(" ");
const rowsOf = (item: TextItem) => layOut(item, 500).rows.map(({ from, to }) => item.text.slice(from, to).trimEnd());

test("changed words keep the PDF's own letters, and the rest keeps its spacing", () => {
  const wide = wordsOf(["ab 3 c"], { places: [0, 0.4, 0.9, 2, 2.5, 4] }); // "ab" close together, and wide gaps around "3"
  expect(placed(wide, "ab 3 c")).toBe("a0 b0.4  0.9 32  2.5 c4");
  expect(placed(wide, "ab a c")).toBe("a0 b0.4  0.9 a2  2.5 c4");
  expect(placed(wide, "ab 33 c")).toBe("a0 b0.4  0.9 32 32.5  3 c4.5");
  expect(placed(wide, "ab 3")).toBe("a0 b0.4  0.9 32");
  expect(placed(wide, "")).toBe("");
  // A letter the font doesn't have, and those that change shape next to each other, need another font. Only their own word gets it.
  const other = (item: TextItem, text: string) => lettersOf(item, text).filter(({ ours }) => ours).map(({ char }) => char);
  expect(other(wide, "ab bx c")).toEqual(["bx"]);
  const bangla = wordsOf(["কম নয়"]);
  expect(other(bangla, "কন নয়")).toEqual(["কন"]);
  expect(placed(bangla, "কম")).toBe("ক0 ম0.5");
});

test("a changed paragraph flows, and rows that don't have to change stay as they were", () => {
  const paragraph = wordsOf(["aaaa bbbb ", "cccc ddd ", "eeee"]);
  expect(rowsOf(paragraph)).toEqual(["aaaa bbbb", "cccc ddd", "eeee"]);
  expect(rowsOf(retyped(paragraph, "aaaa bb cccc ddd eeee"))).toEqual(["aaaa bb", "cccc ddd", "eeee"]);
  expect(rowsOf(retyped(paragraph, "aaaa cccc ddd eeee"))).toEqual(["aaaa cccc", "ddd eeee"]);
  expect(rowsOf(retyped(paragraph, "aaaa bbbbbb cccc ddd eeee"))).toEqual(["aaaa", "bbbbbb", "cccc ddd", "eeee"]);
  expect(rowsOf(retyped(paragraph, "aaaa bbbb\ncccc ddd eeee"))).toEqual(["aaaa bbbb", "cccc ddd", "eeee"]);
  expect(rowsOf({ ...paragraph, width: 30 })).toEqual(["aaaa", "bbbb", "cccc", "ddd", "eeee"]);
  expect(rowsOf({ ...paragraph, width: 12 })).toEqual(["aa", "aa", "bb", "bb", "cc", "cc", "dd", "d", "ee", "ee"]);
  // A hyphen at the end of a row goes away with it.
  const divided = wordsOf(["aaaa bb\u00ad", "cccc ddd"]);
  const shown = (item: TextItem) => layOut(item, 500).rows.map(({ runs }) => runs.flatMap(({ letters }) => letters.map(({ char }) => char)).join(""));
  expect(shown(divided)).toEqual(["aaaa bb\u00ad", "cccc ddd"]);
  expect(shown({ ...divided, width: 100 })).toEqual(["aaaa bbcccc ddd"]);

  // Words of a stretched row are moved apart until it's full, but not in the last one.
  const stretched = retyped(wordsOf(["aaaa bbbb ", "cccc ddd ", "eeee"], { align: "justify" }), "aa bbbb cccc ddd eeee");
  const ends = layOut(stretched, 500).rows.map(({ runs }) => Math.max(...runs.flatMap(({ letters }) => letters.filter(({ char }) => char !== " ").map(({ x, width }) => x + width))));
  expect(rowsOf(stretched)).toEqual(["aa bbbb", "cccc ddd", "eeee"]);
  expect(ends[0]).toBeCloseTo(50);
  expect(ends[2]).toBeCloseTo(20);
});

test("a row that's stretched far stays whole, and the cells of a table stay apart", () => {
  const texts = (rows: [string, number][][]) => {
    const lines = rows.flatMap((row, y) => row.map(([text, x]) => ({ ...wordsOf([text]).line!, x, y: y * 12, width: text.length * 5 })));
    return paragraphsOf({ lines: lines.map((line, i) => ({ ...line, shows: [i] })), cells: [], shows: [], rules: [] } as unknown as Parameters<typeof paragraphsOf>[0]).map(({ text }) => text);
  };
  const stretched: [string, number][] = [["cccc", 0], ["dddd", 32], ["eeeeeee", 65]];
  expect(texts([[["aaaaaa", 0], ["bbbbbbbbbbbbb", 35]], stretched])).toEqual(["aaaaaa bbbbbbbbbbbbb cccc dddd eeeeeee"]); // the row above is in two pieces, close together
  expect(texts([[["aaaa", 0], ["bbbb", 32], ["fffffff", 65]], stretched])).toHaveLength(6);
});

test("the cursor stands where the letters are, and goes where it's put", () => {
  const paragraph = wordsOf(["aaaa bbbb ", "cccc ddd ", "eeee"]);
  const layout = layOut(paragraph, 500);
  expect([0, 4, 9, 10, 23].map((at) => cursorAt(paragraph, layout, at))).toEqual([{ row: 0, x: 0 }, { row: 0, x: 20 }, { row: 0, x: 45 }, { row: 1, x: 0 }, { row: 2, x: 20 }]);
  const [, second] = layout.rows;
  expect(nearestTo(paragraph, layout, 21, second.y)).toBe(14);
  expect(nearestTo(paragraph, layout, 1e6, second.y)).toBe(18); // before its last space, because after it is the next row
  expect(nearestTo(paragraph, layout, -5, 1e6)).toBe(19);
});

test("undo knows what counts as a step", () => {
  const sheets = [{ id: 1, page: 0, turn: 0, size: [100, 100] as [number, number] }] as State["present"]["sheets"];
  const text = (id: number, words: string): TextItem => ({ id, sheet: 1, turn: 0, kind: "text", x: 0, y: 0, text: words, size: 10, color: "#000000", family: "sans", bold: false, italic: false, align: "left" });
  const open = (item: TextItem, shows?: [number, number][], from = start({ sheets, items: [], removed: {} })): State => ({ ...from, pending: [{ item, shows }], selected: item.id, typing: true });

  // An empty text that's never typed in leaves no trace.
  expect(settle(open(text(1, ""))).past).toHaveLength(0);
  // Typing is one step, and taking it all back leaves none.
  let state = open(text(1, ""));
  for (const words of ["a", "ab", "abc"]) state = changeItem(state, text(1, words), "text 1");
  expect(state.past).toHaveLength(1);
  expect(settle(changeItem(state, text(1, ""), "text 1")).past).toHaveLength(0);
  state = settle(state);
  expect(redo(undo(state)).present).toEqual(state.present);

  // Opening a line hides the words under it, but only a change takes them out.
  const line = { ...text(2, "old"), line: wordsOf(["old"]).line };
  const opened = open(line, [[4, 100]], state);
  expect(removedIn(opened)).toEqual({ 0: [[4, 100]] });
  expect(settle(opened).present.removed).toEqual({});
  const gone = removeSelected(opened);
  expect([gone.present.removed, gone.present.items.length]).toEqual([{ 0: [[4, 100]] }, 1]);
  expect(undo(gone).present.removed).toEqual({});
  // A new change ends what could be redone.
  expect(commit(undo(gone), { items: [] }).future).toEqual([]);
});

test("finds what's under a paragraph, and how far it moves when the paragraph gets longer", () => {
  let shows = 0;
  const at = (x: number, y: number, rows: string[], width = 200): Line => {
    const { line } = wordsOf(rows);
    return { ...line!, x, y, width, shows: [shows++], rows: line!.rows };
  };
  const paragraph = at(50, 100, ["aaaa bbbb ", "cccc ddd ", "eeee"]); // to 124
  const lines = [
    paragraph,
    at(50, 150, ["below"]), // 1
    at(50, 170, ["a ", "b ", "c ", "d "]), // 2: to 206
    at(320, 100, ["a ", "b ", "c "]), // 3: the other column
    at(320, 150, ["a ", "b ", "c "]), // 4
    at(50, 300, ["under both columns"], 470), // 5
    at(320, 340, ["and what follows"]), // 6
    at(280, 700, ["Page 1"], 30), // 7: 0.875 of the height
    at(50, 780, ["Made by us"]), // 8
  ];
  const page = { lines, cells: [], shows: lines.map((_, i) => i), gaps: lines.map(() => 0), pictured: 0, rules: [] } as unknown as Parameters<typeof under>[1];
  const parts: Parameters<typeof under>[2]["parts"] = [
    { kind: "path", box: { x: 0, y: 0, w: 600, h: 800 } }, // 0: the color of the page
    { kind: "clip", box: { x: 40, y: 220, w: 220, h: 60 } }, // 1
    { kind: "picture", picture: 0, box: { x: 50, y: 230, w: 100, h: 40 }, within: 1 }, // 2
    { kind: "picture", picture: 1, box: { x: 320, y: 230, w: 100, h: 40 } }, // 3
  ];
  const flow = under(paragraph, page, { parts, clips: [] }, [600, 800])!;
  expect([[...flow.shows], [...flow.parts], [...flow.pictures], [...flow.tall]]).toEqual([[1, 2, 5, 6], [2, 1], [0], []]);
  // In the frame of a table, the frame gets longer, and the row beside it goes along.
  const framed = under(paragraph, page, { parts: [{ kind: "path", straight: true, box: { x: 45, y: 88, w: 210, h: 45 } }, { kind: "path", straight: true, box: { x: 255, y: 88, w: 60, h: 45 } }], clips: [] }, [600, 800])!;
  expect([...framed.tall]).toEqual([0, 1]);

  const open: TextItem = { ...fromLine(paragraph, { id: 1, sheet: 1, turn: 0 }), flow };
  const sheets = [{ id: 1, page: 0, turn: 0, size: [600, 800] }] as State["present"]["sheets"];
  const draft = (...items: Item[]) => ({ items, sheets, removed: {} });
  const pushesOn = (...items: Item[]) => spread(draft(...items), new Map()).on.get(1)!.pushes;
  const moving = (old: Item[], now: Item[]) => flowing(draft(...old), draft(...now), new Map());
  expect(pushesOn(open)).toEqual([]);
  const longer = retyped(open, `${open.text}\na\nb`);
  const [push] = pushesOn(longer);
  expect([push.by, push.short]).toEqual([expect.closeTo(24), false]);
  const [most] = pushesOn(retyped(open, open.text + "\na".repeat(60)));
  expect([most.by, most.short]).toEqual([expect.closeTo(flow.room), true]);

  // What was added goes along, but what someone puts somewhere in the same step stays there.
  const mark = (id: number, x: number, y: number): ShapeItem => ({ id, sheet: 1, turn: 0, kind: "shape", shape: "rectangle", x, y, w: 10, h: 10, color: "#000000", thick: 1 });
  const [low, high, beside] = [mark(2, 60, 160), mark(3, 60, 60), mark(4, 330, 160)];
  const ys = (items: Item[]) => (items as ShapeItem[]).map(({ y }) => Math.round(y));
  const grown = moving([open, low, high, beside], [longer, low, high, beside]);
  expect(ys(grown).slice(1)).toEqual([184, 60, 160]);
  expect(ys(moving(grown, [open, ...grown.slice(1)])).slice(1)).toEqual([160, 60, 160]);
  expect(ys(moving([open, low], [longer, { ...low, y: 170 }])).slice(1)).toEqual([170]);
  // A paragraph that's moved away pushes nothing, until it's back.
  const away = moving(grown, [{ ...grown[0], x: 90 } as TextItem, ...grown.slice(1)]);
  expect([pushesOn(...away), ys(away).slice(1)]).toEqual([[], [160, 60, 160]]);
  const back = moving(away, [{ ...away[0], x: 50 } as TextItem, ...away.slice(1)]);
  expect(ys(back)).toEqual(ys(grown));

  // One that got longer itself, and is pushed by one above it, still pushes what's below.
  const second: TextItem = { ...fromLine(lines[1], { id: 5, sheet: 1, turn: 0 }), flow: under(lines[1], page, { parts, clips: [] }, [600, 800]) };
  const both = moving([open, second, low], [open, retyped(second, "below\na"), low]);
  const under2 = mark(6, 60, both[2].kind === "shape" ? both[2].y + 40 : 0);
  const more = moving(both, [...both, under2]);
  const pushed = moving(more, [longer, ...more.slice(1)]);
  expect(ys(pushed).slice(1).map((y, i) => y - ys([...both, under2])[i + 1])).toEqual([24, 24, 24]);
});

/** A page of rows that are 10 points high: how far down each is, and what it says. Drawings have a box instead. */
function rowsAt(rows: [number, string, number?][], drawings: { box: { x: number; y: number; w: number; h: number }; straight?: boolean }[] = []): Bands {
  return {
    size: [400, 600], texts: [], back: [], whole: false, row: 2, paragraph: 10, gaps: rows.map(() => 0),
    rows: rows.map(([y, text, size = 10], n) => ({ y, h: size, shows: [n], parts: [], pictures: [], text, size, left: 50, right: 50 + text.length * 5 })),
    drawings: drawings.map((one, n) => ({ n, ...one })),
  };
}
const full = "one row that goes on over the whole width, and then on"; // 270 points
/** Rows from the top to the end of a page, between a header and a page number. */
const book = (n: number, rows = 24) => rowsAt([[30, "The book"], ...Array.from({ length: rows }, (_, i): [number, string] => [60 + i * 20, `${full} ${"abcdefghijklmnopqrstuvwxyz"[(i * 7 + n) % 26]}`]), [570, `Page ${n}`]]);

test("finds the text of a page without its header, footer, footnotes and watermark", () => {
  const said = (...pages: (Bands | undefined)[]) => {
    const { bands, after, common, foot } = bodyOf([undefined, pages[0], pages[1], pages[2], undefined]);
    return { first: bands[0]?.y, last: bands.at(-1)?.y, after, foot, common: [[...common.shows], [...common.parts]] };
  };
  // The header is the same on every page. A page number isn't, so it isn't repeated on pages that are added.
  expect(said(book(1), book(2), book(3))).toEqual({ first: 60, last: 520, after: 2, foot: 570, common: [[0], []] });
  // The page before isn't full, so something new starts on this one.
  expect(said(book(1, 9), book(2), book(3)).after).toBeUndefined();
  expect(said(undefined, book(1), book(2)).after).toBeUndefined();
  // Only one page: its number is known by its place.
  expect(said(undefined, book(1), undefined)).toMatchObject({ last: 520, foot: 570 });
  // The same page twice isn't one large header.
  expect(said(undefined, book(1), book(1))).toMatchObject({ last: 520, foot: 570 });
  // Footnotes stay: small rows under a short line.
  const noted = rowsAt([...Array.from({ length: 10 }, (_, i): [number, string] => [60 + i * 20, full]), [500, "1 See there", 8], [510, "2 And there", 8]], [{ box: { x: 50, y: 490, w: 100, h: 0.5 }, straight: true }]);
  expect(said(undefined, noted, undefined)).toMatchObject({ last: 240, foot: 490 });
  // A drawing that's on every page under the words is a watermark. It doesn't hold them together, and stays.
  const marked = [1, 2].map((n) => ({ ...book(n), drawings: [{ n: 0, box: { x: 80, y: 150, w: 240, h: 300 } }] }));
  expect(said(undefined, ...marked)).toMatchObject({ first: 60, last: 520, common: [[0], [0]] });
  expect(bodyOf([undefined, undefined, marked[0], undefined, undefined]).bands).toHaveLength(11);
});

test("text goes on to the next page when a page is full, and comes back", () => {
  const pages = [book(1), book(2), book(3, 5)];
  const bodies = new Map(pages.map((_, i) => [i, bodyOf([i - 2, i - 1, i, i + 1, i + 2].map((n) => pages[n]))]));
  const sheets = pages.map((_, page) => ({ id: page + 1, page, turn: 0, size: [400, 600] })) as State["present"]["sheets"];
  // The third row of the first page.
  const line = { ...wordsOf(["aaaa bbbb "]).line!, x: 50, y: 109, width: 300, shows: [3] };
  const flow: Flow = { high: 13.5, edge: 350, cut: 119, left: -Infinity, right: Infinity, across: Infinity, until: 565, room: 20, shows: new Set(Array.from({ length: 21 }, (_, i) => i + 4)), parts: new Set(), pictures: new Set(), tall: new Set() };
  const open: TextItem = { ...fromLine(line, { id: 1, sheet: 1, turn: 0 }), flow };
  const grown = (rows: number) => retyped(open, open.text + "\na".repeat(rows));
  const draft = (...items: Item[]) => ({ items, sheets, removed: { 0: [[3, 0]] } as State["present"]["removed"] });
  /** Where the rows of a page of the PDF are now: on which page, and how far down. */
  const rowsOn = (items: Item[], known = bodies) => {
    const all = spread(draft(...items), known);
    return { ...all, rows: all.sheets.map((sheet) => layersOf(sheet, all, draft(...items)).flatMap(({ page, changes }) => pages[page].rows.flatMap(({ y, text }, n) => { const by = placing(changes)("shows", n); return by === undefined ? [] : [[page, Math.round(y + by - (changes.share?.k ?? 0) * 612), text] as const]; })).sort((a, b) => a[1] - b[1])) };
  };

  // Before a page is known, the text only moves as far as there's room, and it says which page it needs.
  expect(rowsOn([grown(4)], new Map())).toMatchObject({ waits: 0 });
  expect(rowsOn([grown(4)], new Map([[0, bodies.get(0)!]]))).toMatchObject({ waits: 1 });

  // Four rows of 12 points: the last three of this page go on, and the next page moves down.
  const { rows, sheets: now, waits } = rowsOn([grown(4)]);
  expect([now.length, waits]).toEqual([3, undefined]);
  expect(rows[0].slice(-3).map(([page, y]) => [page, y])).toEqual([[0, 488], [0, 508], [0, 570]]);
  expect(rows[1].slice(0, 6).map(([page, y]) => [page, y])).toEqual([[1, 30], [0, 60], [0, 80], [0, 100], [1, 112], [1, 132]]);
  // Nothing is lost, nothing is twice, and nothing stands on something else.
  const total = (list: typeof rows) => list.flat().filter(([, , text]) => text.startsWith("one row")).length;
  expect(total(rows)).toBe(24 + 24 + 5);
  for (const page of rows) page.slice(1).forEach(([, y], i) => expect(y - page[i][1]).toBeGreaterThanOrEqual(12));
  expect(Math.max(...rows.flatMap((page) => page.filter(([, , text]) => !text.startsWith("Page")).map(([, y]) => y)))).toBeLessThan(535);

  // After the last page come new ones. They have the header, but no page number.
  const much = rowsOn([grown(80)]);
  expect(much.sheets.map(({ added }) => added)).toEqual([undefined, undefined, undefined, 3, 3]);
  expect(total(much.rows)).toBe(24 + 24 + 5);
  expect([much.rows[3][0].slice(1), much.rows[3].some(([, , text]) => text.startsWith("Page"))]).toEqual([[30, "The book"], false]);
  // The paragraph itself is on three pages, and its rows are between their headers and footers.
  const lists = itemsOf(much, [grown(80)]);
  expect(much.sheets.map(({ id }) => lists.get(id)?.length ?? 0)).toEqual([1, 1, 1, 0, 0]);
  const [words] = lists.get(1)! as TextItem[];
  for (const { y } of layOut(words, 350).rows) expect((words.y + y) % 612).toBeGreaterThan(60);

  // What was added goes along to the next page, and back.
  const mark: ShapeItem = { id: 9, sheet: 1, turn: 0, kind: "shape", shape: "rectangle", x: 60, y: 521, w: 10, h: 8, color: "#000000", thick: 1 };
  const moved = flowing(draft(open, mark), draft(grown(4), mark), bodies);
  expect(itemsOf(spread(draft(...moved), bodies), moved).get(2)).toEqual([moved[1]]);
  expect((moved[1] as ShapeItem).y).toBeGreaterThan(612 + 60);
  expect((flowing(draft(...moved), draft(open, moved[1]), bodies)[1] as ShapeItem).y).toBeCloseTo(521);

  // A mark over two rows goes on to the next page with one of them.
  const marked: Item = { id: 8, sheet: 1, turn: 0, kind: "mark", boxes: [460, 480].map((y) => ({ x: 50, y: y - 1, w: 90, h: 13 })) } as unknown as Item;
  const [, split] = flowing(draft(open, marked), draft(grown(4), marked), bodies) as (Item & { boxes: { y: number }[] })[];
  expect(split.boxes.map(({ y }) => y)).toEqual([507, 671]);

  // What's marked on the next page belongs to the page its words come from, and goes along with them.
  const there = { ...marked, id: 5, sheet: 2, boxes: [{ x: 50, y: 59, w: 90, h: 13 }] } as Item;
  const [four] = flowing(draft(open), draft(grown(4)), bodies);
  const onWords = flowing(draft(four), draft(four, there), bodies);
  expect(onWords[1]).toMatchObject({ sheet: 1, boxes: [{ y: 671 }] });
  expect(flowing(draft(...onWords), draft(grown(0), onWords[1]), bodies)[1]).toMatchObject({ sheet: 1, boxes: [{ y: 479 }] });

  // What someone moves on a later page stays on it, also when no other text of its own page is there any more.
  const last = { ...fromLine({ ...line, y: 529, shows: [24] }, { id: 6, sheet: 1, turn: 0 }), flow: { ...flow, cut: 539, shows: new Set<number>(), room: 0 } } as TextItem;
  const both = (...items: Item[]) => ({ ...draft(...items), removed: { 0: [[3, 0], [24, 0]] } as State["present"]["removed"] });
  const [grownOne, pushed] = flowing(both(open, last), both(grown(1), last), bodies) as TextItem[];
  const aside = flowing(both(grownOne, pushed), both(grownOne, { ...pushed, x: 90, y: pushed.y + 4 }), bodies);
  const after = spread(both(...aside), bodies);
  expect(itemsOf(after, aside).get(2)).toEqual([aside[1]]);
  expect(aside[1]).toMatchObject({ x: 90, y: pushed.y + 4, away: true });
  expect(flowing(both(...aside), both(open, aside[1]), bodies)[1]).toEqual(aside[1]);
  expect(itemsOf(spread({ ...both(...aside), sheets: [sheets[0]] }, bodies), aside).get(1.000001)).toEqual([aside[1]]);

  // Something put on a page that was added stays there, and changes nothing else. The page stays with it.
  const alone = { sheets: [sheets[0]], removed: draft().removed };
  const [long] = flowing({ ...alone, items: [open] }, { ...alone, items: [grown(4)] }, bodies);
  const added = spread({ ...alone, items: [long] }, bodies).sheets[1];
  const note: Item = { ...mark, id: 7, sheet: added.id, y: 300 };
  const kept = flowing({ ...alone, items: [long] }, { ...alone, items: [long, note] }, bodies);
  expect(kept).toEqual([long, note]);
  expect(spread({ ...alone, items: [open, note] }, bodies).sheets.map(({ added }) => added)).toEqual([undefined, 1]);

  // Pages that aren't next to each other in the PDF don't belong together.
  const apart = spread({ ...draft(grown(4)), sheets: [sheets[0], sheets[2], sheets[1]] }, bodies);
  expect(apart.sheets.map(({ id, added }) => added ?? id)).toEqual([1, 1, 3, 2]);
});

test("moves what's under a paragraph in the contents of the page", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const link = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [50, 390, 90, 410], QuadPoints: [50, 410, 90, 410, 50, 390, 90, 390] }));
  page.node.set(PDFName.of("Annots"), doc.context.obj([link]));
  const commands = [
    String.raw`BT /F 10 Tf 1 0 0 1 50 600 Tm (first) Tj 1 0 0 1 50 400 Tm (dash \226 `, // then a byte that isn't ASCII
    ") Tj 0 -20 Td 3 Ts(raised)Tj 0 Ts 1 0.2 0 1 50 360 Tm [(slanted)] TJ (next) ' ET",
    "40 380 m 40 620 l S", // beside both
    "q 50 300 40 20 re W n 0 0 1 rg 50 300 40 20 re f Q",
  ];
  const bytes = [...ascii(commands[0]), 0x92, ...ascii(commands.slice(1).join("\n"))];
  writeContents(page, Uint8Array.from(bytes));
  const { parts } = partsOf(page);
  expect(parts.map(({ kind }) => kind)).toEqual(["path", "clip", "path"]);
  const flow: Flow = { high: 0, edge: 600, cut: 210, left: -Infinity, right: Infinity, across: Infinity, until: Infinity, room: 100, shows: new Set([1, 2, 3, 4]), parts: new Set([1, 2]), pictures: new Set(), tall: new Set([0]) };
  await changeContents(page, { pushes: [{ by: 30, flow }] });

  const after = partsOf(page).parts.map(({ box }) => box);
  expect(after[0]).toMatchObject({ y: 180, h: 270 });
  expect(after.slice(1).map(({ y, h }) => [y, h])).toEqual([[510, 20], [510, 20]]);
  const now = readContents(page);
  expect(findShows(now, doc.context).map(({ codes }) => codes.length)).toEqual([5, 7, 6, 7, 4].map((length, i) => (i === 1 ? length + 1 : length)));
  expect([...now]).toEqual(expect.arrayContaining([0x92]));
  const said = new TextDecoder("latin1").decode(now);
  expect(said).toMatch(/\(first\) Tj/);
  expect(said).toMatch(/-30(\.0+)? Ts \(dash/);
  expect(said).toMatch(/3 Ts -27(\.0+)? Ts \(raised\)Tj 3(\.0+)? Ts 0 Ts/); // "3 Ts-27 Ts" would be one word to most readers
  const annotation = doc.context.lookup(link, PDFDict);
  expect([annotation.get(PDFName.of("Rect"))!.toString(), annotation.get(PDFName.of("QuadPoints"))!.toString()]).toEqual(["[ 50 360 90 380 ]", "[ 50 380 90 380 50 360 90 360 ]"]);
});

test("several things are chosen, changed and deleted in one step", () => {
  const sheets = [{ id: 1, page: 0, turn: 90, size: [100, 200] }, { id: 2, page: null, turn: 0, size: [100, 100] }] as State["present"]["sheets"];
  const shape = (id: number, x: number, sheet = 1, turn = 90): ShapeItem => ({ id, sheet, turn, kind: "shape", shape: "rectangle", x, y: x, w: 10, h: 20, color: "#000000", thick: 1 });
  const picture: ImageItem = { id: 9, sheet: 1, turn: 0, kind: "image", x: 5, y: 5, w: 20, h: 20, was: { n: 3, box: { x: 5, y: 5, w: 20, h: 20 } } };
  const ids = (state: State) => chosenIn(state).map(({ id }) => id);
  const from = start({ sheets, items: [shape(1, 10), shape(2, 30), shape(3, 50, 2, 0)], removed: {} });

  const one = gather(from, [{ item: shape(1, 10) }], true);
  expect([one.selected, one.group]).toEqual([1, undefined]);
  const two = gather(one, [{ item: picture, shows: [] }], true);
  expect([two.selected, ids(two)]).toEqual([undefined, [1, 9]]);
  expect(ids(gather(two, [{ item: shape(1, 10) }], true))).toEqual([9]); // chosen again, so it's let go
  expect(ids(gather(two, [{ item: shape(3, 50, 2, 0) }], true))).toEqual([3]); // on another page
  expect(two.past).toHaveLength(0);

  // They line up as the page is seen, though it was turned after the picture was found and before the shape was drawn.
  const lined = changeItem(two, aligned(chosenIn(two), sheets[0], "left"));
  expect(lined.present.items.filter(({ id }) => id !== 2 && id !== 3)).toEqual([shape(1, 10), { ...picture, y: 170 }]);
  expect([lined.present.pictures, lined.past.length]).toEqual([{ 0: [3] }, 1]);

  const gone = removeSelected(two);
  expect([gone.present.items.map(({ id }) => id), gone.present.pictures, ids(gone)]).toEqual([[2, 3], { 0: [3] }, []]);
  expect(undo(gone).present).toEqual(from.present);
});

test("Bangla is read in the order it's spoken, and wrong letters are noticed", () => {
  const read = (parts: string[]) => spoken(parts.map((text) => ({ text, piece: 0, box: { x: 0, y: 0, w: 1, h: 1 } }))).map(({ text }) => text).join("");
  expect(read([..."িকতাব"])).toBe("কিতাব");
  expect(read(["ে", "ক", "া", "ন"])).toBe("কোন");
  expect(read([..."কিতাব ভালো"])).toBe("কিতাব ভালো");
  expect(makesSense("এটি একটি পরীক্ষামূলক বাংলা ডকুমেন্ট। যুক্তাক্ষর: ক্ষ, জ্ঞ, ষ্ণ")).toBe(true);
  expect(makesSense("Plain English, 100%")).toBe(true);
  expect(makesSense("ক্ষামূত$, প্রশ+ন, ি থবাংজ্ঞন াজ্ঞন কাষ্ণ")).toBe(false);
});

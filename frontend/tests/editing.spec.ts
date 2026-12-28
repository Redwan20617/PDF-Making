import { PDFDocument } from "@cantoo/pdf-lib";
import { changeItem, commit, redo, removedIn, removeSelected, settle, start, undo, type State } from "@/lib/editing-state";
import type { Letter, Line, Look, TextItem } from "@/lib/editor";
import { find } from "@/lib/find";
import { makesSense, spoken } from "@/lib/pdf/bangla";
import { findShows, withoutShows } from "@/lib/pdf/content";
import { cursorAt, layOut, nearestTo, retyped } from "@/lib/type";
import { expect, test } from "./fixtures";

// Texts are measured on a canvas. Here, every letter is half as wide as it's high.
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ({ measureText: (text: string) => ({ width: text.length * 50 }) }) }) } });

const letters = (text: string) => [...text].map((char) => ({ text: char }));
const ascii = (text: string) => new TextEncoder().encode(text);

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
  const open = (item: TextItem, shows?: [number, number][], from = start({ sheets, items: [], removed: {} })): State => ({ ...from, pending: { item, shows }, selected: item.id, typing: true });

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

test("Bangla is read in the order it's spoken, and wrong letters are noticed", () => {
  const read = (parts: string[]) => spoken(parts.map((text) => ({ text, piece: 0, box: { x: 0, y: 0, w: 1, h: 1 } }))).map(({ text }) => text).join("");
  expect(read([..."িকতাব"])).toBe("কিতাব");
  expect(read(["ে", "ক", "া", "ন"])).toBe("কোন");
  expect(read([..."কিতাব ভালো"])).toBe("কিতাব ভালো");
  expect(makesSense("এটি একটি পরীক্ষামূলক বাংলা ডকুমেন্ট। যুক্তাক্ষর: ক্ষ, জ্ঞ, ষ্ণ")).toBe(true);
  expect(makesSense("Plain English, 100%")).toBe(true);
  expect(makesSense("ক্ষামূত$, প্রশ+ন, ি থবাংজ্ঞন াজ্ঞন কাষ্ণ")).toBe(false);
});

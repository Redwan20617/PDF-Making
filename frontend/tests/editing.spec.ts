import { PDFDocument } from "@cantoo/pdf-lib";
import { changeItem, commit, redo, removedIn, removeSelected, settle, start, undo, type State } from "@/lib/editing-state";
import type { Letter, Line, TextItem } from "@/lib/editor";
import { find } from "@/lib/find";
import { makesSense, spoken } from "@/lib/pdf/bangla";
import { findShows, withoutShows } from "@/lib/pdf/content";
import { ownLetters } from "@/lib/type";
import { expect, test } from "./fixtures";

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

/** A line in a font where every letter is half as wide as it's high. */
function lineOf(text: string, places = [...text].map((_, i) => i * 0.5)): Line {
  const shape = (char: string): Letter => ({ char, code: char.codePointAt(0)!, x: 0, width: 0.5, space: char === " " });
  return {
    text, letters: [...text].map((char, i) => ({ ...shape(char), x: places[i], from: i, to: i + 1 })), known: new Map([...text].map((char) => [char, shape(char)])),
    shows: [0], x: 0, y: 0, size: 10, stretch: 1, slant: 0, thick: 0, width: text.length * 5, space: 0.5, color: "#000000", font: "f", name: "F", bytes: 1, family: "sans", bold: false, italic: false,
  };
}
const places = (line: Line, text: string) => ownLetters(line, text)?.map(({ char, x }) => `${char}${x}`).join(" ");

test("changed words keep the PDF's own letters, and the rest keeps its spacing", () => {
  const wide = lineOf("ab 3 c", [0, 0.4, 0.9, 2, 2.5, 4]); // "ab" close together, and wide gaps around "3"
  expect(places(wide, "ab 3 c")).toBe("a0 b0.4  0.9 32  2.5 c4");
  expect(places(wide, "ab a c")).toBe("a0 b0.4  0.9 a2  2.5 c4");
  expect(places(wide, "ab 33 c")).toBe("a0 b0.4  0.9 32 32.5  3 c4.5");
  expect(places(wide, "ab 3")).toBe("a0 b0.4  0.9 32");
  expect(ownLetters(wide, "ab x c")).toBeUndefined(); // the font has no x
  expect(ownLetters(wide, "")).toEqual([]);
  // Letters that change shape next to each other can't be put together one by one. Whole words can be taken out.
  const bangla = lineOf("কম নয়");
  expect(ownLetters(bangla, "কন নয়")).toBeUndefined();
  expect(places(bangla, "কম")).toBe("ক0 ম0.5");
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
  const line = { ...text(2, "old"), line: lineOf("old") };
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

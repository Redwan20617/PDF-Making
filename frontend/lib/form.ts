import { digits } from "./bangla";
import type { Align, Base, Box, Family } from "./editor";
import { FAMILIES, layOut, ROW } from "./type";

export type FieldType = "text" | "date" | "check" | "radio" | "dropdown" | "list" | "signature";
export type Option = { value: string; label: string };
/** How the words in a field look. */
export type Look = { /** Letter height, or 0 for one that fits the box. */ size: number; color: string; family: Family; bold: boolean; italic: boolean; align: Exclude<Align, "justify">; multiline: boolean; /** One box for each letter. */ cells?: number };
/** A text, the value of an option, or the name of the box that's ticked. Lists can have several. */
export type Answer = string | string[];

/** One of the places where a field is shown, measured from the top left corner of its page as it's seen. */
export type Place = Box & { /** Counted over all places of the file. */ own: number; page: number; look: Look; /** Thickness and color of its border. */ edge: number; ink?: string; /** What a box or circle stands for, and how it's called. */ on: string; label: string };
export type Field = {
  /** Fields with one name share one answer. */
  name: string;
  type: FieldType;
  /** What the author says about it. */
  hint: string;
  required: boolean;
  /** Can be read, not changed. */
  fixed: boolean;
  options: Option[];
  /** A dropdown that also takes other words. */
  open: boolean;
  /** A list that takes more than one answer. */
  several: boolean;
  /** The most letters it takes. */
  most?: number;
  /** How a date is written, such as dd/mm/yyyy. */
  format?: string;
  /** Other readers work out its value with a script. */
  computed: boolean;
  /** Has a digital signature already. */
  signed: boolean;
  answer: Answer;
  places: Place[];
};

/** One place of a field while a form is being made. Places with the same name are one field, with one answer. */
export type FieldItem = Base & Box & Pick<Field, "type" | "name" | "hint" | "required" | "options" | "open" | "most" | "format"> & Pick<Place, "look" | "edge" | "ink"> & {
  kind: "field";
  /** What a circle stands for. */
  choice: string;
  /** Which place it was in the PDF, if it was there already. */
  own?: number;
};
export type NewField = Omit<FieldItem, keyof Base | keyof Box>;

export const FIELDS: Record<FieldType, { name: string; size: [w: number, h: number] }> = {
  text: { name: "Text", size: [160, 20] },
  check: { name: "Checkbox", size: [14, 14] },
  radio: { name: "Choice", size: [14, 14] },
  dropdown: { name: "Dropdown", size: [140, 20] },
  list: { name: "List", size: [140, 60] },
  date: { name: "Date", size: [100, 20] },
  signature: { name: "Signature", size: [180, 44] },
};
export const DATE_FORMATS = ["dd/mm/yyyy", "mm/dd/yyyy", "yyyy-mm-dd", "d mmm yyyy"];
export const ticks = (type: FieldType) => type === "check" || type === "radio";

export const newField = (type: FieldType): NewField => ({
  kind: "field", type, name: "", hint: "", required: false, open: false, choice: "",
  options: type === "dropdown" ? ["Option 1", "Option 2", "Option 3"].map((value) => ({ value, label: value })) : [],
  format: type === "date" ? DATE_FORMATS[0] : undefined,
  look: { size: 0, color: "#000000", family: "sans", bold: false, italic: false, align: "left", multiline: false },
  edge: 1,
  ink: ticks(type) ? "#666666" : undefined, // the others are made to stand on a line or in a box of the page
});

/** The first of "Text 1", "Text 2" and so on, or of "Name", "Name 2" and so on, that isn't taken. */
export function freeName(wanted: string, taken: Set<string>, numbered = false) {
  const base = wanted.replace(/ [\d০-৯]+$/, "") || wanted;
  if (!numbered && !taken.has(wanted)) return wanted;
  let i = numbered ? 1 : 2;
  while (taken.has(`${base} ${digits(i)}`)) i++;
  return `${base} ${digits(i)}`;
}

/** Names in a PDF can't have full stops, because those join the parts of a name. */
export const cleanName = (name: string) => name.replace(/[.\s]+/g, " ").trim();

/** The same, for words of the page: not too long, and not cut in the middle of a word. */
export const shortName = (words: string) => cleanName(cleanName(words).replace(/^(.{0,60})(?:\s.*|$)/, "$1").slice(0, 60));

/** The fields a PDF already has, ready to be changed. Sheets are numbered from 1. */
export const itemsOf = (fields: Field[], firstId: number): FieldItem[] =>
  fields.flatMap(({ places, type, name, hint, required, options, open, most, format }) =>
    places.map(({ own, page, x, y, w, h, look, edge, ink, label }): FieldItem => ({ kind: "field", id: firstId + own, sheet: page + 1, turn: 0, x, y, w, h, own, type, name, hint, required, options, open, most, format, look, edge, ink, choice: type === "radio" ? label : "" })),
  );

export const isEmpty = (answer: Answer) => !answer.length || (typeof answer === "string" && !answer.trim());
export const sameAnswer = (a: Answer, b: Answer) => String(a) === String(b);
/** What people see of an answer. */
export const shownAs = ({ options }: Pick<Field, "options">, answer: Answer) => [answer].flat().map((one) => options.find(({ value }) => value === one)?.label ?? one).join(", ");

const LEAST = 4; // the smallest letters an answer is shrunk to
const BANGLA = /[\u0980-\u09ff]/;

export type Written = { size: number; /** Height of a row, in letter heights. */ row: number; pad: number; rows: { x: number; y: number; text: string }[] };

/** Places an answer in its box, `w` by `h`, for the screen and for the file. Words that don't fit get smaller. */
export function layAnswer(text: string, look: Look, w: number, h: number, edge = 0): Written {
  const row = BANGLA.test(text) ? ROW : 1.17;
  const base = FAMILIES[look.family].baseline - (ROW - row) / 2;
  const pad = Math.min(2 + edge, w / 10);
  const [wide, high] = [w - pad * 2, h - edge * 2];
  const at = (size: number, width?: number) => layOut({ ...look, id: 0, sheet: 0, turn: 0, kind: "text", x: 0, y: 0, text, size, width }, Infinity);
  const natural = high / ROW;

  if (look.cells) {
    const each = w / look.cells;
    const size = Math.max(LEAST, Math.min(look.size || natural, natural, each * 1.2));
    const letters = [...new Intl.Segmenter().segment(text)].map(({ segment }) => segment);
    const rows = letters.map((letter, i) => ({ text: letter, x: each * (i + 0.5) - layOut({ ...look, id: 0, sheet: 0, turn: 0, kind: "text", x: 0, y: 0, text: letter, size }, Infinity).w / 2, y: (h - size * row) / 2 + base * size }));
    return { size, row, pad: 0, rows };
  }
  if (!look.multiline) {
    text = text.replace(/\s*\n\s*/g, " ");
    const wanted = look.size || natural;
    const size = Math.max(LEAST, Math.min(wanted, natural * 1.2, (wanted * wide) / Math.max(1, at(wanted).w)));
    const { w: used } = at(size);
    const share = { left: 0, center: 0.5, right: 1 }[look.align];
    return { size, row, pad, rows: [{ text, x: pad + (wide - used) * share, y: (h - size * row) / 2 + base * size }] };
  }
  let size = look.size || 12;
  while (size > LEAST && at(size, wide).rows.length * size * row > high - pad) size = Math.max(LEAST, size * 0.94);
  return { size, row, pad, rows: at(size, wide).rows.map(({ runs: [run] }, i) => ({ text: run?.text ?? "", x: pad + (run?.x ?? 0), y: edge + pad / 2 + (i * row + base) * size })) };
}

/** Names of date parts, the way Adobe Acrobat writes them. */
export function writeDate(iso: string, format: string) {
  const [year, month, day] = iso.split("-").map(Number);
  const named = (length: "short" | "long") => new Date(Date.UTC(2000, month - 1, 1)).toLocaleString("en", { month: length, timeZone: "UTC" });
  const parts: Record<string, string> = { yyyy: String(year).padStart(4, "0"), yy: String(year % 100).padStart(2, "0"), mmmm: named("long"), mmm: named("short"), mm: String(month).padStart(2, "0"), m: String(month), dd: String(day).padStart(2, "0"), d: String(day) };
  return format.replace(/yyyy|yy|mmmm|mmm|mm|m|dd|d/g, (part) => parts[part]);
}

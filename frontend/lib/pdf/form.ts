import {
  PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, decodePDFRawStream, StandardFonts,
  type PDFDocument, type PDFObject, type PDFPage,
} from "@cantoo/pdf-lib";
import { apply, type Box, type Matrix, type Point } from "@/lib/editor";
import { isEmpty, layAnswer, sameAnswer, shownAs, ticks, type Answer, type Field, type FieldType, type Look, type Option, type Place } from "@/lib/form";
import { loadFonts } from "@/lib/type";
import { dropUnused, openPdf, savePdf, type WorkOptions } from "./document";
import { PdfError } from "./error";
import { styleOf } from "./read-page";
import { nameFor, viewOf } from "./stamp";
import { openTypesetter } from "./typeset";

const key = PDFName.of;
export const n = (value: number) => String(Math.round(value * 1000) / 1000);

/** What the bits of a field's flags mean. */
export const FLAGS = { fixed: 1, required: 2, multiline: 1 << 12, secret: 1 << 13, noneOff: 1 << 14, radio: 1 << 15, button: 1 << 16, dropdown: 1 << 17, open: 1 << 18, file: 1 << 20, several: 1 << 21, cells: 1 << 24, rich: 1 << 25 };
const [HIDDEN, UNSEEN] = [2, 32]; // flags of a place
export const isSeen = (dict: PDFDict) => !((get(dict, "F", PDFNumber)?.asNumber() ?? 0) & (HIDDEN | UNSEEN));

type Kind<T> = Function & { prototype: T }; // not a constructor, because the library keeps those to itself
export const as = <T>(value: PDFObject | undefined, kind: Kind<T>) => (value instanceof kind ? (value as T) : undefined);
export const get = <T>(dict: PDFDict | undefined, name: string, kind: Kind<T>) => as(dict?.lookup(key(name)), kind);
const numbers = (list?: PDFArray) => (list ? Array.from({ length: list.size() }, (_, i) => as(list.lookup(i), PDFNumber)?.asNumber() ?? 0) : []);

/** Names in a PDF are bytes. Those of forms are nearly always UTF-8. */
export const nameOf = (text: string) => key(String.fromCharCode(...new TextEncoder().encode(text)));
function nameText(name: PDFName) {
  const bytes = name.asBytes();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("latin1").decode(bytes);
  }
}
export function textOf(value: PDFObject | undefined): string {
  if (value instanceof PDFString || value instanceof PDFHexString) return value.decodeText();
  if (value instanceof PDFName) return nameText(value);
  if (value instanceof PDFRawStream) return PDFHexString.of(Array.from(decodePDFRawStream(value).decode(), (byte) => byte.toString(16).padStart(2, "0")).join("")).decodeText();
  return "";
}

/** A place and everything it belongs to, itself first. */
export function family(dict: PDFDict) {
  const all = [dict];
  for (let up = get(dict, "Parent", PDFDict); up && !all.includes(up); up = get(up, "Parent", PDFDict)) all.push(up);
  return all;
}
/** A value of its own, or the nearest one above it. */
export const inherited = (all: PDFDict[], name: string) => all.find((dict) => dict.lookup(key(name)) !== undefined)?.lookup(key(name));

/** One place on a page where a field is shown. */
export type Widget = {
  page: number;
  dict: PDFDict;
  ref?: PDFRef;
  all: PDFDict[];
  /** The part that has the name and the value. Often the same as `dict`. */
  field: PDFDict;
  name: string;
  type: FieldType;
  flags: number;
  /** The name of its ticked look. */
  on: string;
};

function statesOf(dict: PDFDict) {
  const looks = get(get(dict, "AP", PDFDict), "N", PDFDict);
  return looks ? looks.keys().filter((name) => name !== key("Off")) : [];
}

/** Every field that people can see, in the order of the pages. Buttons that only do something are left out. */
export function widgetsOf(doc: PDFDocument): Widget[] {
  const found: Widget[] = [];
  doc.getPages().forEach((sheet, page) => {
    const list = get(sheet.node, "Annots", PDFArray);
    for (let i = 0; i < (list?.size() ?? 0); i++) {
      const dict = as(list!.lookup(i), PDFDict);
      if (!dict || dict.lookup(key("Subtype")) !== key("Widget")) continue;
      const all = family(dict);
      const field = all.find((one) => one.has(key("T"))) ?? all.find((one) => one.has(key("FT"))) ?? dict;
      const flags = as(inherited(all, "Ff"), PDFNumber)?.asNumber() ?? 0;
      const kind = textOf(inherited(all, "FT"));
      const type: FieldType | undefined =
        kind === "Tx" ? (flags & FLAGS.file ? undefined : "text")
        : kind === "Ch" ? (flags & FLAGS.dropdown ? "dropdown" : "list")
        : kind === "Btn" ? (flags & FLAGS.button ? undefined : flags & FLAGS.radio ? "radio" : "check")
        : kind === "Sig" ? "signature" : undefined;
      const [a, b, c, d] = numbers(get(dict, "Rect", PDFArray));
      const seen = isSeen(dict) && Math.abs(c - a) >= 1 && Math.abs(d - b) >= 1;
      if (!type || !seen) continue;
      const names = all.map((one) => textOf(one.lookup(key("T")))).filter(Boolean).reverse();
      const ref = list!.get(i);
      const state = statesOf(dict)[0];
      found.push({ page, dict, ref: ref instanceof PDFRef ? ref : undefined, all, field, flags, type, name: names.join(".") || `#${found.length + 1}`, on: state ? nameText(state) : type === "check" ? "Yes" : `Choice${found.length + 1}` });
    }
  });
  return found;
}

/** From the page's own measures to the page as it's seen, from its top left corner. */
export function toView(page: PDFPage): Matrix {
  const { height, matrix: [a, b, c, d, e, f] } = viewOf(page);
  const [x, y] = [-(a * e + b * f), -(c * e + d * f)]; // turned back, because the matrix only turns and moves
  return [a, -c, b, -d, x, height - y];
}
/** The box around two corners after moving them. */
export function boxThrough(matrix: Matrix, corners: [Point, Point]): Box {
  const [[a, b], [c, d]] = corners.map((corner) => apply(matrix, corner));
  return { x: Math.min(a, c), y: Math.min(b, d), w: Math.abs(c - a), h: Math.abs(d - b) };
}

const cmyk = ([c, m, y, k]: number[]) => [c, m, y].map((part) => (1 - part) * (1 - k));
const toHex = (parts: number[]) => `#${(parts.length === 1 ? [parts[0], parts[0], parts[0]] : parts.length === 4 ? cmyk(parts) : parts).slice(0, 3).map((part) => Math.round(Math.min(1, Math.max(0, part)) * 255).toString(16).padStart(2, "0")).join("")}`;

function lookOf(doc: PDFDocument, { all, flags, type }: Widget): Look {
  const form = get(doc.catalog, "AcroForm", PDFDict);
  const about = textOf(inherited(all, "DA")) || textOf(form?.lookup(key("DA")));
  const [, font = "", size = "0"] = /\/(\S*)\s+(-?[\d.]+)\s+Tf/.exec(about) ?? [];
  const color = [...about.matchAll(/((?:[\d.]+\s+){1,4})(?:g|rg|k)\b/g)].at(-1)?.[1].trim().split(/\s+/).map(Number) ?? [0];
  const known = [...all, form].map((one) => get(get(get(one, "DR", PDFDict), "Font", PDFDict), font, PDFDict)).find(Boolean);
  const style = known ? styleOf(known) : { family: /^(ti|times)/i.test(font) ? "serif" as const : /^co/i.test(font) ? "mono" as const : "sans" as const, bold: /bo/i.test(font), italic: /ob|it|bi$/i.test(font) };
  const side = as(inherited(all, "Q"), PDFNumber)?.asNumber() ?? as(form?.lookup(key("Q")), PDFNumber)?.asNumber() ?? 0;
  const most = as(inherited(all, "MaxLen"), PDFNumber)?.asNumber();
  return {
    size: Math.abs(Number(size)) || 0,
    color: toHex(color),
    family: style.family, bold: style.bold, italic: style.italic,
    align: (["left", "center", "right"] as const)[side] ?? "left",
    multiline: type === "text" && !!(flags & FLAGS.multiline),
    cells: type === "text" && flags & FLAGS.cells && most ? most : undefined,
  };
}

/** The border of a place: its thickness, and a color if it has one. */
function edgeOf({ dict }: Widget) {
  const about = get(dict, "MK", PDFDict);
  const ink = numbers(get(about, "BC", PDFArray));
  const old = numbers(get(dict, "Border", PDFArray))[2];
  const thick = get(get(dict, "BS", PDFDict), "W", PDFNumber)?.asNumber() ?? old ?? 1;
  return { edge: ink.length ? thick : 0, ink: ink.length && thick ? toHex(ink) : undefined };
}

function optionsOf(all: PDFDict[]): Option[] {
  const list = as(inherited(all, "Opt"), PDFArray);
  return Array.from({ length: list?.size() ?? 0 }, (_, i) => {
    const one = list!.lookup(i);
    const [value, label] = one instanceof PDFArray ? [textOf(one.lookup(0)), textOf(one.lookup(1))] : [textOf(one), textOf(one)];
    return { value, label };
  });
}

function answerOf(group: Widget[], options: Option[]): Answer {
  const [{ all, type }] = group;
  const value = inherited(all, "V");
  if (ticks(type)) {
    const states = group.map(({ on }) => on);
    const told = value ? textOf(value) : textOf(group.find(({ dict }) => states.includes(textOf(dict.lookup(key("AS")))))?.dict.lookup(key("AS")));
    if (states.includes(told)) return told;
    return group[options.findIndex((one) => one.value === told)]?.on ?? "";
  }
  const values = value instanceof PDFArray ? Array.from({ length: value.size() }, (_, i) => textOf(value.lookup(i))) : [textOf(value)].filter(Boolean);
  if (type === "list") return values;
  return type === "text" ? (values[0] ?? "").replace(/\r\n?/g, "\n") : (values[0] ?? "");
}

const DATES = ["m/d", "m/d/yy", "mm/dd/yy", "mm/yy", "d-mmm", "d-mmm-yy", "dd-mmm-yy", "yy-mm-dd", "mmm-yy", "mmmm-yy", "mmm d, yyyy", "mmmm d, yyyy"]; // numbered this way by Adobe Acrobat
function scriptOf(all: PDFDict[], when: string) {
  const actions = as(inherited(all, "AA"), PDFDict);
  return textOf(get(actions, when, PDFDict)?.lookup(key("JS")));
}
function formatOf(all: PDFDict[]) {
  const script = `${scriptOf(all, "F")} ${scriptOf(all, "K")}`;
  const [, format, numbered] = /AFDate_(?:Format|Keystroke)(?:Ex\(\s*["']([^"']+)["']|\(\s*(\d+))/.exec(script) ?? [];
  return format ?? (numbered ? DATES[Number(numbered)] : undefined);
}

/** Takes every field off the pages, to show the rest of them. Signatures that are already there stay. */
export function hideFields(doc: PDFDocument) {
  const fields = new Set(widgetsOf(doc).filter(({ type, all }) => type !== "signature" || !(inherited(all, "V") instanceof PDFDict)).map(({ dict }) => dict as PDFObject));
  for (const { node } of doc.getPages()) {
    const list = get(node, "Annots", PDFArray);
    if (list) node.set(key("Annots"), doc.context.obj(list.asArray().filter((one) => !fields.has(doc.context.lookup(one)!))));
  }
}

export type Form = { fields: Field[]; /** Made with an Adobe format of its own, which only Adobe's programs can show. */ adobeOnly: boolean };

export function readForm(doc: PDFDocument): Form {
  const groups = new Map<string, Widget[]>();
  const widgets = widgetsOf(doc);
  for (const widget of widgets) groups.set(widget.name, [...(groups.get(widget.name) ?? []), widget]);
  const views = doc.getPages().map(toView);
  const fields = [...groups].map(([name, group]): Field => {
    const [first] = group;
    const { all, flags, type } = first;
    const options = optionsOf(all);
    const [boxes, format] = [ticks(type), type === "text" ? formatOf(all) : undefined];
    return {
      name,
      type: format ? "date" : type,
      format,
      hint: textOf(inherited(all, "TU")).trim(),
      required: !!(flags & FLAGS.required),
      fixed: !!(flags & (type === "text" ? FLAGS.fixed | FLAGS.secret : FLAGS.fixed)), // a password may never be stored in the file
      options: boxes ? [] : options,
      open: type === "dropdown" && !!(flags & FLAGS.open),
      several: type === "list" && !!(flags & FLAGS.several),
      most: type === "text" ? as(inherited(all, "MaxLen"), PDFNumber)?.asNumber() || undefined : undefined,
      computed: !!scriptOf(all, "C"),
      signed: type === "signature" && inherited(all, "V") instanceof PDFDict,
      answer: answerOf(group, options),
      places: group.map((widget, i): Place => {
        const [a, b, c, d] = numbers(get(widget.dict, "Rect", PDFArray));
        return { own: widgets.indexOf(widget), page: widget.page, ...boxThrough(views[widget.page], [[a, b], [c, d]]), look: lookOf(doc, widget), ...edgeOf(widget), on: boxes ? widget.on : "", label: boxes ? (options[i]?.label ?? widget.on) : "" };
      }),
    };
  });
  const form = get(doc.catalog, "AcroForm", PDFDict);
  return { fields, adobeOnly: !fields.length && !!form?.has(key("XFA")) };
}

// ---- Writing ----

const paint = (parts: number[], line = false) => {
  const command = { 1: "g", 3: "rg", 4: "k" }[parts.length];
  return command ? `${parts.map(n).join(" ")} ${line ? command.toUpperCase() : command}\n` : "";
};
export const rgb = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255);

function circle(cx: number, cy: number, r: number) {
  const k = r * 0.5522847; // makes four curves look like a circle
  const at = (...parts: number[]) => parts.map(n).join(" ");
  return `${at(cx + r, cy)} m ${at(cx + r, cy + k, cx + k, cy + r, cx, cy + r)} c ${at(cx - k, cy + r, cx - r, cy + k, cx - r, cy)} c ${at(cx - r, cy - k, cx - k, cy - r, cx, cy - r)} c ${at(cx + k, cy - r, cx + r, cy - k, cx + r, cy)} c h`;
}

/** Draws fields the way they look with an answer in them. Readers only show what's drawn. */
export async function openDresser(doc: PDFDocument) {
  const { context } = doc;
  const type = await openTypesetter(doc);

  function measure({ dict }: Widget) {
    const [a, b, c, d] = numbers(get(dict, "Rect", PDFArray));
    const [w, h] = [Math.abs(c - a), Math.abs(d - b)];
    const turn = (((get(get(dict, "MK", PDFDict), "R", PDFNumber)?.asNumber() ?? 0) % 360) + 360) % 360;
    return turn === 90 ? { w: h, h: w, matrix: [0, 1, -1, 0, w, 0] } : turn === 180 ? { w, h, matrix: [-1, 0, 0, -1, w, h] } : turn === 270 ? { w: h, h: w, matrix: [0, -1, 1, 0, 0, h] } : { w, h, matrix: [1, 0, 0, 1, 0, 0] };
  }

  /** The background and border. */
  function frame(widget: Widget, w: number, h: number, round: boolean) {
    const about = get(widget.dict, "MK", PDFDict);
    const style = get(widget.dict, "BS", PDFDict);
    const fill = paint(numbers(get(about, "BG", PDFArray)));
    const { edge, ink } = edgeOf(widget);
    const shape = (inset: number) => (round ? circle(w / 2, h / 2, Math.min(w, h) / 2 - inset) : `${[inset, inset, w - inset * 2, h - inset * 2].map(n).join(" ")} re`);
    let result = fill ? `${fill}${shape(0)} f\n` : "";
    if (!ink) return result;
    const kind = textOf(style?.lookup(key("S")));
    const dash = kind === "D" ? `[${(numbers(get(style, "D", PDFArray)).map(n).join(" ") || "3")}] 0 d ` : "";
    result += `${paint(rgb(ink), true)}${n(edge)} w ${dash}${kind === "U" ? `0 ${n(edge / 2)} m ${n(w)} ${n(edge / 2)} l` : shape(edge / 2)} S\n`;
    return result;
  }

  const stream = (look: string, { w, h, matrix }: ReturnType<typeof measure>, resources: PDFDict) =>
    context.register(context.flateStream(look, { Type: "XObject", Subtype: "Form", BBox: [0, 0, w, h], Matrix: matrix, Resources: resources }));

  function dressBox(widget: Widget) {
    const size = measure(widget);
    const { w, h } = size;
    const round = widget.type === "radio";
    const { color } = lookOf(doc, widget);
    const back = frame(widget, w, h, round);
    const side = Math.min(w, h);
    const at = (x: number, y: number) => `${n(w / 2 + (x - 0.5) * side)} ${n(h / 2 + (y - 0.5) * side)}`;
    const sign = textOf(get(widget.dict, "MK", PDFDict)?.lookup(key("CA")));
    const mark = round || sign === "l"
      ? `${paint(rgb(color))}${circle(w / 2, h / 2, side * 0.27)} f\n`
      : `${paint(rgb(color), true)}${n(side * 0.12)} w 1 J 1 j ${sign === "8" ? `${at(0.25, 0.25)} m ${at(0.75, 0.75)} l ${at(0.25, 0.75)} m ${at(0.75, 0.25)} l` : `${at(0.22, 0.5)} m ${at(0.42, 0.28)} l ${at(0.78, 0.74)} l`} S\n`;
    const looks = context.obj({ Off: stream(back, size, context.obj({})) });
    looks.set(nameOf(widget.on), stream(back + mark, size, context.obj({})));
    widget.dict.set(key("AP"), context.obj({ N: looks }));
  }

  async function dressText(widget: Widget, field: Pick<Field, "options">, answer: Answer) {
    const size = measure(widget);
    const { w, h } = size;
    const look = lookOf(doc, widget);
    const { edge } = edgeOf(widget);
    const resources = context.obj({}) as PDFDict;
    const named = (kind: "Font" | "XObject", ref: PDFRef) => {
      if (!resources.has(key(kind))) resources.set(key(kind), context.obj({}));
      const list = resources.lookup(key(kind), PDFDict);
      const known = list.entries().find(([, value]) => value === ref);
      const name = known?.[0] ?? key(`${kind[0]}${list.keys().length}`);
      if (!known) list.set(name, ref);
      return name;
    };
    let words = "";
    const color = paint(rgb(look.color));
    const row = async (text: string, x: number, y: number, letters: number) => text.trim() && (words += await type.write(text.trimEnd(), look, letters, x, h - y, named));
    if (widget.type === "list") {
      const rows = field.options.length ? field.options : [answer].flat().map((value) => ({ value, label: value }));
      await ready(look, rows.map(({ label }) => label).join(" "));
      const letters = look.size || Math.min(12, Math.max(6, (h - edge * 2) / Math.max(1, rows.length) / 1.35));
      const high = letters * 1.35;
      const room = Math.max(1, Math.floor((h - edge * 2) / high));
      const first = Math.max(0, Math.min(rows.length - room, rows.findIndex(({ value }) => answer.includes(value))));
      widget.field.set(key("TI"), PDFNumber.of(first));
      for (const [i, { value, label }] of rows.slice(first, first + room).entries()) {
        if (answer.includes(value)) words += `0.6 0.757 0.855 rg ${[edge, h - edge - (i + 1) * high, w - edge * 2, high].map(n).join(" ")} re f\n${color}`;
        const { rows: [{ x, y, text }], size: fits } = layAnswer(label, { ...look, size: letters, multiline: false }, w, high, edge);
        await row(text, x, edge + i * high + y, fits);
      }
    } else {
      const text = shownAs(field, answer);
      await ready(look, text);
      const { rows, size: letters } = layAnswer(text, look, w, h, edge);
      for (const { text: part, x, y } of rows) await row(part, x, y, letters);
    }
    const inside = [edge, edge, w - edge * 2, h - edge * 2].map((value) => n(Math.max(0, value))).join(" ");
    const lines = look.cells && edge ? `${paint(rgb(edgeOf(widget).ink ?? "#000000"), true)}${n(edge)} w ${Array.from({ length: look.cells - 1 }, (_, i) => `${n((w / look.cells!) * (i + 1))} 0 m ${n((w / look.cells!) * (i + 1))} ${n(h)} l`).join(" ")} S\n` : "";
    widget.dict.set(key("AP"), context.obj({ N: stream(`${frame(widget, w, h, false)}${lines}/Tx BMC\nq\n${inside} re W n\n${color}${words}Q\nEMC\n`, size, resources) }));
  }
  const ready = (look: Look, text: string) => loadFonts({ ...look, kind: "text", id: 0, sheet: 0, turn: 0, x: 0, y: 0, text });

  return {
    dress: async (widget: Widget, field: Pick<Field, "options">, answer: Answer) => (ticks(widget.type) ? dressBox(widget) : dressText(widget, field, answer)),
    finish: type.finish,
  };
}

/** The document's list of fields, made if it has none. Fields that were only on their page are added to it. */
export function formOf(doc: PDFDocument) {
  const { context, catalog } = doc;
  let form = get(catalog, "AcroForm", PDFDict);
  if (!form) catalog.set(key("AcroForm"), context.register((form = context.obj({}) as PDFDict)));
  const branch = <T extends PDFObject>(parent: PDFDict, name: string, kind: Kind<T>, empty: T) => {
    const known = get(parent, name, kind);
    if (!known) parent.set(key(name), empty);
    return known ?? empty;
  };
  const fields = branch(form, "Fields", PDFArray, context.obj([]));
  // Other readers need these two fonts to change an answer.
  const fonts = branch(branch(form, "DR", PDFDict, context.obj({}) as PDFDict), "Font", PDFDict, context.obj({}) as PDFDict);
  for (const [name, font] of [["Helv", StandardFonts.Helvetica], ["ZaDb", StandardFonts.ZapfDingbats]]) {
    if (!fonts.has(key(name))) fonts.set(key(name), context.obj({ Type: "Font", Subtype: "Type1", BaseFont: font, ...(name === "Helv" && { Encoding: "WinAnsiEncoding" }) }));
  }
  if (!form.has(key("DA"))) form.set(key("DA"), PDFString.of("/Helv 0 Tf 0 g"));

  const listed = new Set(Array.from({ length: fields.size() }, (_, i) => fields.lookup(i)));
  for (const { all, ref } of widgetsOf(doc)) {
    const top = all.at(-1)!;
    if (listed.has(top)) continue;
    listed.add(top);
    const at = all.length === 1 ? ref : all.at(-2)!.get(key("Parent"));
    if (at instanceof PDFRef) fields.push(at);
  }
  return { form, fields };
}

/** Puts an answer in the field itself, where other programs read it. */
function store(group: Widget[], { type, options }: Field, answer: Answer) {
  for (const { field, dict, on } of group) {
    if (ticks(type)) {
      field.set(key("V"), answer ? nameOf(String(answer)) : key("Off"));
      dict.set(key("AS"), answer === on ? nameOf(on) : key("Off"));
      continue;
    }
    const values = [answer].flat().map((one) => PDFHexString.fromText(one));
    if (values.length > 1) field.set(key("V"), field.context.obj(values));
    else if (values.length) field.set(key("V"), values[0]);
    else field.delete(key("V"));
    if (type === "dropdown" || type === "list") {
      const places = [answer].flat().map((one) => options.findIndex(({ value }) => value === one)).filter((at) => at >= 0).sort((a, b) => a - b);
      if (places.length) field.set(key("I"), field.context.obj(places));
      else field.delete(key("I"));
    }
    if (dict !== field) dict.delete(key("V"));
    for (const one of [field, dict]) one.delete(key("RV")); // a second copy of the text, with its own look
  }
}

/** The commands that draw a field or comment on its page, where it's seen now. Nothing when it has no drawing. */
export function stamped(page: PDFPage, dict: PDFDict) {
  const looks = get(dict, "AP", PDFDict);
  let shown = looks?.get(key("N"));
  if (looks?.lookup(key("N")) instanceof PDFDict) shown = looks.lookup(key("N"), PDFDict).get(as(dict.lookup(key("AS")), PDFName) ?? key("Off"));
  const drawing = as(dict.context.lookup(shown), PDFStream);
  if (!drawing || !(shown instanceof PDFRef)) return undefined;
  // Stretches the drawing over its place, the way the standard says.
  const [a, b, c, d] = numbers(get(dict, "Rect", PDFArray));
  const [left, bottom, right, top] = numbers(get(drawing.dict, "BBox", PDFArray));
  const matrix = numbers(get(drawing.dict, "Matrix", PDFArray));
  const corners = ([[left, bottom], [right, bottom], [left, top], [right, top]] as Point[]).map((corner) => apply((matrix.length === 6 ? matrix : [1, 0, 0, 1, 0, 0]) as Matrix, corner));
  const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
  const [x, y, w, h] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  if (!(w > 0 && h > 0)) return undefined;
  const [sx, sy] = [Math.abs(c - a) / w, Math.abs(d - b) / h];
  drawing.dict.set(key("Type"), key("XObject"));
  drawing.dict.set(key("Subtype"), key("Form")); // some apps leave these out
  return `q ${[sx, 0, 0, sy, Math.min(a, c) - x * sx, Math.min(b, d) - y * sy].map((value) => value.toFixed(5)).join(" ")} cm ${nameFor(page, "XObject", shown)} Do Q\n`;
}

/** Adds commands to a page, in its own measures and over everything that's there. */
export function drawAfter(page: PDFPage, look: string) {
  const { context } = page.doc;
  const contents = page.node.Contents();
  const own = contents instanceof PDFArray ? contents.asArray() : contents ? [page.node.get(key("Contents"))!] : [];
  page.node.set(key("Contents"), context.obj([context.getPushGraphicsStateContentStream(), ...own, context.getPopGraphicsStateContentStream(), context.register(context.flateStream(look))]));
}

/** Makes what's drawn in the fields part of the pages, and takes the fields away. Those waiting for a digital signature stay. */
function flatten(doc: PDFDocument) {
  const { context } = doc;
  const { form, fields } = formOf(doc);
  const stays = new Set<PDFObject>();
  for (const page of doc.getPages()) {
    const list = get(page.node, "Annots", PDFArray);
    if (!list) continue;
    const kept: PDFObject[] = [];
    let look = "";
    for (let i = 0; i < list.size(); i++) {
      const dict = as(list.lookup(i), PDFDict);
      if (dict?.lookup(key("Subtype")) !== key("Widget")) {
        kept.push(list.get(i));
        continue;
      }
      const all = family(dict!);
      const signature = textOf(inherited(all, "FT")) === "Sig";
      if (signature && !(inherited(all, "V") instanceof PDFDict)) {
        kept.push(list.get(i));
        stays.add(all.at(-1)!);
        continue;
      }
      if (!isSeen(dict!)) continue;
      look += stamped(page, dict!) ?? "";
    }
    page.node.set(key("Annots"), context.obj(kept));
    if (look) drawAfter(page, look);
  }
  if (!stays.size) return void doc.catalog.delete(key("AcroForm"));
  form.set(key("Fields"), context.obj(fields.asArray().filter((ref) => stays.has(context.lookup(ref)!))));
}

/**
 * Makes the answers in a form part of the pages, also those that aren't drawn yet. Call it before copying pages into a new
 * document: the form itself doesn't come along, and without it Chrome shows nothing where the answers were.
 */
export async function keepAnswers(doc: PDFDocument) {
  if (!doc.catalog.has(key("AcroForm"))) return;
  const { form } = formOf(doc);
  const undrawn = ({ dict }: Widget) => !get(dict, "AP", PDFDict)?.lookup(key("N"));
  if (form.lookup(key("NeedAppearances"))?.toString() === "true" || widgetsOf(doc).some(undrawn)) await redraw(doc, form, new Set());
  flatten(doc);
}

/** Draws the places in `changed` again, and all those that other readers would show empty. Then drops the settings that were only true for the old file. */
export async function redraw(doc: PDFDocument, form: PDFDict, changed: Set<PDFDict>, /** Names for the ticked look of new boxes. */ states = new Map<PDFDict, string>()) {
  const stale = form.lookup(key("NeedAppearances"))?.toString() === "true"; // what's drawn in this file isn't what its fields say
  const dresser = await openDresser(doc);
  const widgets = widgetsOf(doc);
  for (const field of readForm(doc).fields) {
    for (const { own } of field.places) {
      const widget = widgets[own];
      const { dict } = widget;
      const drawn = ticks(field.type) ? statesOf(dict).length > 0 : field.type === "signature" || get(get(dict, "AP", PDFDict), "N", PDFStream);
      if (!drawn || changed.has(dict) || (stale && !ticks(field.type) && !isEmpty(field.answer))) await dresser.dress({ ...widget, on: states.get(dict) ?? widget.on }, field, field.answer);
    }
  }
  await dresser.finish();
  form.delete(key("XFA")); // a second copy of the form, with the old answers
  form.delete(key("NeedAppearances"));
  const rights = get(doc.catalog, "Perms", PDFDict);
  for (const name of ["UR", "UR3"]) rights?.delete(key(name)); // Adobe Reader refuses the file if these don't fit it anymore
}

export type Answers = Record<string, Answer>;

/** Saves the answers. `lock` makes them part of the pages, so that they can't be typed over. */
export async function fillForm(file: File, answers: Answers, lock: boolean, { signal, onProgress }: WorkOptions = {}) {
  const steps = 3;
  onProgress?.({ step: 0, steps, label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  const { form } = formOf(doc);
  const { fields } = readForm(doc);
  const widgets = widgetsOf(doc);
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps, label: "Writing your answers" });
  const changed = new Set<PDFDict>();
  for (const field of fields) {
    const answer = answers[field.name] ?? field.answer;
    if (field.type === "signature" || sameAnswer(answer, field.answer)) continue;
    const group = widgets.filter(({ name }) => name === field.name);
    store(group, field, answer);
    if (!ticks(field.type)) group.forEach(({ dict }) => changed.add(dict));
  }
  await redraw(doc, form, changed);
  if (lock) flatten(doc);
  await dropUnused(doc); // the answers from before
  signal?.throwIfAborted();
  onProgress?.({ step: 2, steps, label: "Checking the new PDF" });
  const saved = await savePdf(doc, signal);
  if (!lock) {
    const now = new Map(readForm(await openPdf(new File([saved.blob], file.name))).fields.map(({ name, answer }) => [name, answer]));
    if (fields.some(({ name, answer }) => !sameAnswer(now.get(name) ?? "", answers[name] ?? answer))) throw new PdfError("Some answers didn't end up in the new file, so it wasn't saved.");
  }
  return saved;
}

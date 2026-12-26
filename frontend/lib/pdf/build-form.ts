import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString, type PDFObject, type PDFPage } from "@cantoo/pdf-lib";
import type { Box, Matrix } from "@/lib/editor";
import { cleanName, itemsOf, ticks, type FieldItem } from "@/lib/form";
import { dropUnused, openPdf, savePdf, type WorkOptions } from "./document";
import { PdfError } from "./error";
import { boxThrough, FLAGS, formOf, get, inherited, n, readForm, redraw, rgb, textOf, toView, widgetsOf, type Widget } from "./form";

const key = PDFName.of;
const KINDS = { text: "Tx", date: "Tx", check: "Btn", radio: "Btn", dropdown: "Ch", list: "Ch", signature: "Sig" };
/** What belongs to a field and not to one of its places. */
const OF_FIELD = ["FT", "T", "TU", "TM", "Ff", "V", "DV", "RV", "Opt", "MaxLen", "I", "TI", "Parent"];

const back = ([a, b, c, d, e, f]: Matrix): Matrix => {
  const all = a * d - b * c;
  return [d / all, -b / all, -c / all, a / all, (c * f - d * e) / all, (b * e - a * f) / all];
};
/** From a box on the page as it's seen to the page's own measures. */
function rectOf(page: PDFPage, { x, y, w, h }: Box) {
  const box = boxThrough(back(toView(page)), [[x, y], [x + w, y + h]]);
  return [box.x, box.y, box.x + box.w, box.y + box.h].map((value) => Number(n(value)));
}

const flagsOf = ({ type, required, look, most, open }: FieldItem) =>
  (required ? FLAGS.required : 0) |
  (type === "radio" ? FLAGS.radio | (required ? FLAGS.noneOff : 0) : 0) |
  (type === "dropdown" ? FLAGS.dropdown | (open ? FLAGS.open : 0) : 0) |
  (type === "text" && look.multiline ? FLAGS.multiline : 0) |
  (type === "text" && look.cells && most ? FLAGS.cells : 0);
const SETTABLE = FLAGS.required | FLAGS.open | FLAGS.multiline | FLAGS.cells; // the rest stays as it was in the PDF

const fontOf = ({ look: { size, color } }: FieldItem) => PDFString.of(`/Helv ${n(size)} Tf ${rgb(color).map(n).join(" ")} rg`);

/** Saves a form: `items` are all its fields. Those that were in the PDF and didn't change are left alone. */
export async function buildForm(file: File, items: FieldItem[], { signal, onProgress }: WorkOptions = {}) {
  const steps = 3;
  onProgress?.({ step: 0, steps, label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  const { context } = doc;
  const { form, fields: top } = formOf(doc);
  const widgets = widgetsOf(doc);
  const before = new Map(itemsOf(readForm(doc).fields, 0).map((item) => [item.own!, item]));
  const pages = doc.getPages();
  const changed = new Set<PDFDict>();
  const states = new Map<PDFDict, string>();
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps, label: "Writing the fields" });

  const indexIn = (list: PDFArray | undefined, dict: PDFObject) => (list ? list.asArray().findIndex((one) => context.lookup(one) === dict) : -1);
  function takeFrom(list: PDFArray | undefined, dict: PDFObject) {
    const at = indexIn(list, dict);
    if (at >= 0) list!.remove(at);
    return at;
  }
  /** Takes a field, or a part of one, out of the list of fields. */
  function unlist(dict: PDFDict) {
    takeFrom(get(form, "CO", PDFArray), dict);
    const parent = get(dict, "Parent", PDFDict);
    if (!parent) return void takeFrom(top, dict);
    const kids = get(parent, "Kids", PDFArray);
    const at = takeFrom(kids, dict);
    const names = get(parent, "Opt", PDFArray);
    if (at >= 0 && textOf(parent.lookup(key("FT"))) === "Btn" && names && names.size() > at) names.remove(at); // one for each circle
    if (!kids?.size()) unlist(parent);
  }
  function refOf({ ref, page, dict }: Widget) {
    if (ref) return ref;
    const made = context.register(dict);
    const list = pages[page].node.Annots()!;
    list.set(indexIn(list, dict), made);
    return made;
  }

  function rename({ field, all }: Widget, name: string) {
    field.set(key("T"), PDFHexString.fromText(cleanName(name)));
    const parent = get(field, "Parent", PDFDict);
    if (!parent) return;
    // Its old name had parts, and the first of them are kept in fields above it.
    const above = all.slice(all.indexOf(field));
    for (const one of ["FT", "Ff", "V", "DV", "DA", "Q", "MaxLen", "Opt"]) {
      const value = inherited(above, one);
      if (value) field.set(key(one), value);
    }
    const kids = get(parent, "Kids", PDFArray);
    const ref = kids?.get(indexIn(kids, field));
    unlist(field);
    field.delete(key("Parent"));
    top.push(ref instanceof PDFRef ? ref : context.register(field));
  }

  function border(dict: PDFDict, { edge, ink }: FieldItem) {
    const about = get(dict, "MK", PDFDict) ?? (context.obj({}) as PDFDict);
    dict.set(key("MK"), about);
    if (ink) about.set(key("BC"), context.obj(rgb(ink)));
    else about.delete(key("BC"));
    dict.set(key("BS"), context.obj({ W: ink ? edge : 0, S: "S" }));
  }
  function describe(field: PDFDict, { hint, name, options, most, format, type }: FieldItem, was?: FieldItem) {
    const put = (at: string, value?: PDFObject) => (value ? field.set(key(at), value) : field.delete(key(at)));
    if (hint !== was?.hint) put("TU", PDFHexString.fromText(hint || name));
    if (JSON.stringify(options) !== JSON.stringify(was?.options ?? [])) {
      put("Opt", context.obj(options.map(({ value, label }) => (value === label ? PDFHexString.fromText(value) : context.obj([value, label].map((one) => PDFHexString.fromText(one)))))));
      ["I", "TI"].forEach((one) => put(one));
      if (!options.some(({ value }) => value === textOf(field.lookup(key("V"))))) put("V");
    }
    if (most !== was?.most) put("MaxLen", most ? PDFNumber.of(most) : undefined);
    if (type === "date" && format !== was?.format) {
      const script = (command: string) => ({ S: "JavaScript", JS: PDFString.of(`${command}("${format}");`) });
      put("AA", context.obj({ F: script("AFDate_FormatEx"), K: script("AFDate_KeystrokeEx") }));
    }
  }

  // ---- Fields the PDF had ----

  const kept = new Map(items.filter(({ own }) => own !== undefined).map((item) => [item.own!, item]));
  widgets.forEach((widget, own) => {
    if (kept.has(own)) return;
    takeFrom(pages[widget.page].node.Annots(), widget.dict);
    unlist(widget.dict);
  });
  for (const [own, item] of kept) {
    const [widget, was] = [widgets[own], before.get(own)!];
    const { dict, field, flags } = widget;
    const differs = (...names: (keyof FieldItem)[]) => names.some((name) => JSON.stringify(item[name]) !== JSON.stringify(was[name]));
    if (differs("x", "y", "w", "h")) dict.set(key("Rect"), context.obj(rectOf(pages[widget.page], item)));
    if (differs("edge", "ink")) border(dict, item);
    if (item.look.size !== was.look.size) {
      const about = textOf(inherited(widget.all, "DA")) || textOf(form.lookup(key("DA")));
      dict.set(key("DA"), PDFString.of(about.replace(/-?[\d.]+(\s+Tf)/, `${n(item.look.size)}$1`)));
    }
    if (item.look.align !== was.look.align) dict.set(key("Q"), PDFNumber.of(["left", "center", "right"].indexOf(item.look.align)));
    if (differs("required", "open", "look", "most") && item.type !== "signature") field.set(key("Ff"), PDFNumber.of((flags & ~SETTABLE) | (flagsOf(item) & SETTABLE)));
    describe(field, item, was);
    if (item.name !== was.name && textOf(field.lookup(key("T"))) !== cleanName(item.name)) rename(widget, item.name);
    // A box to tick is stretched with its place, and keeps its own look.
    if (differs("edge", "ink", "look", "options", "most") || (!ticks(item.type) && differs("w", "h"))) changed.add(dict);
  }

  // ---- New fields ----

  const groups = new Map<string, FieldItem[]>();
  const added = items.filter(({ own }) => own === undefined).sort((a, b) => a.sheet - b.sheet || (Math.abs(a.y + a.h - b.y - b.h) > 6 ? a.y + a.h - b.y - b.h : a.x - b.x)); // the order in which the Tab key goes through them
  for (const item of added) groups.set(item.name, [...(groups.get(item.name) ?? []), item]);
  for (const [name, group] of groups) {
    const [first] = group;
    const parts = context.obj({ FT: KINDS[first.type], T: PDFHexString.fromText(cleanName(name)), Ff: flagsOf(first) }) as PDFDict;
    describe(parts, first);
    const known = [...kept.values()].find((item) => item.name === name && item.type === first.type);
    let parent: PDFDict | undefined;
    let at: PDFRef | undefined;
    if (known) {
      const widget = widgets[known.own!];
      const { dict, field, all } = widget;
      if (dict === field) {
        // The field and its only place were one. Now that there are more places, it stands above them.
        const own = refOf(widget);
        parent = context.obj({ Kids: [own] }) as PDFDict;
        at = context.register(parent);
        const list = get(field, "Parent", PDFDict) ? get(get(field, "Parent", PDFDict), "Kids", PDFArray)! : top;
        list.set(indexIn(list, field), at);
        for (const one of OF_FIELD) {
          const value = field.get(key(one));
          if (value) parent.set(key(one), value);
          field.delete(key(one));
        }
        field.set(key("Parent"), at);
      } else {
        parent = field;
        at = all[all.indexOf(field) - 1].get(key("Parent")) as PDFRef;
      }
    } else if (group.length > 1) {
      parent = parts;
      parent.set(key("Kids"), context.obj([]));
      at = context.register(parent);
      top.push(at);
    }

    // Names of ticked circles are best kept plain. Others are written beside them.
    const names = get(parent, "Opt", PDFArray);
    const plain = !names && (!!known || group.every(({ choice }) => /^[\w ()+-]{1,60}$/.test(choice) && choice !== "Off"));
    if (first.type === "radio" && !plain && !names) parts.set(key("Opt"), context.obj([]));
    const written = names ?? get(parts, "Opt", PDFArray);
    const used = new Set(known && widgets.filter(({ field }) => field === widgets[known.own!].field).map(({ on }) => on));
    for (const item of group) {
      const page = pages[item.sheet - 1];
      const turn = ((page.getRotation().angle % 360) + 360) % 360;
      const dict = context.obj({ Type: "Annot", Subtype: "Widget", F: 4, P: page.ref, Rect: rectOf(page, item), MK: { ...(turn && { R: turn }), ...(ticks(item.type) && { CA: PDFString.of(item.type === "radio" ? "l" : "4") }) }, DA: fontOf(item), Q: ["left", "center", "right"].indexOf(item.look.align) }) as PDFDict;
      border(dict, item);
      if (ticks(item.type)) dict.set(key("AS"), key("Off"));
      if (item.type === "radio") {
        let number = written?.size() ?? 0;
        while (used.has(String(number))) number++; // some may be gone, so the count alone isn't enough
        used.add(String(number));
        states.set(dict, plain ? item.choice : String(number));
        if (!plain) written!.push(PDFHexString.fromText(item.choice));
      }
      if (!parent) for (const [one, value] of parts.entries()) dict.set(one, value);
      else dict.set(key("Parent"), at!);
      const ref = context.register(dict);
      if (parent) get(parent, "Kids", PDFArray)!.push(ref);
      else top.push(ref);
      const list = page.node.Annots() ?? context.obj([]);
      page.node.set(PDFName.Annots, list);
      list.push(ref);
      changed.add(dict);
    }
  }

  await redraw(doc, form, changed, states);
  await dropUnused(doc); // what was in deleted fields
  signal?.throwIfAborted();
  onProgress?.({ step: 2, steps, label: "Checking the new PDF" });
  const saved = await savePdf(doc, signal);
  const now = itemsOf(readForm(await openPdf(new File([saved.blob], file.name))).fields, 0);
  const found = items.every((item) => now.some((one) => one.sheet === item.sheet && one.type === item.type && [one.name, cleanName(one.name)].includes(cleanName(item.name)) && Math.hypot(one.x - item.x, one.y - item.y, one.w - item.w, one.h - item.h) < 1));
  if (!found || now.length !== items.length) throw new PdfError("Some fields didn't end up in the new file, so it wasn't saved.");
  return saved;
}

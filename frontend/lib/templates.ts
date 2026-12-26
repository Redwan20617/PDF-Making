import type { Box, Sheet } from "./editor";
import { FIELDS, freeName, type FieldItem, type NewField } from "./form";

/** The fields of a form, to use on other PDFs. Nothing of the PDF itself is in it. */
export type Template = { id: string; name: string; sizes: [number, number][]; fields: (NewField & Box & { page: number })[] };

const KEY = "form-templates";
const isTemplate = (one: Template) =>
  typeof one?.name === "string" && Array.isArray(one.sizes) && Array.isArray(one.fields) &&
  one.fields.every((field) => field?.type in FIELDS && typeof field.name === "string" && Array.isArray(field.options) && !!field.look && [field.page, field.x, field.y, field.w, field.h].every(Number.isFinite) && !!one.sizes[field.page]);

/** Those saved in this browser. */
export function readTemplates(): Template[] {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "[]") as Template[]).filter(isTemplate);
  } catch {
    return []; // private windows of some browsers refuse
  }
}
export function saveTemplates(all: Template[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}

export const toTemplate = (name: string, sheets: Sheet[], items: FieldItem[]): Template => ({
  id: crypto.randomUUID(),
  name,
  sizes: sheets.map(({ size }) => size),
  fields: items.map(({ kind, type, name, hint, required, options, open, most, format, look, edge, ink, choice, sheet, x, y, w, h }) => ({ kind, type, name, hint, required, options, open, most, format, look, edge, ink, choice, page: sheet - 1, x, y, w, h })),
});

/** Whether two boxes share more than a part of their width and height. */
export const overlaps = (a: Box, b: Box, part = 0.4) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > Math.min(a.w, b.w) * part && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > Math.min(a.h, b.h) * part;

/** New fields next to those that are there: without the ones that are in the way, and with names that aren't taken. */
export function fitIn(fields: (NewField & Box & { page: number })[], items: FieldItem[], nextId: () => number): FieldItem[] {
  const taken = new Set(items.map(({ name }) => name));
  const names = new Map<string, string>();
  return fields
    .filter((field) => !items.some((item) => item.sheet === field.page + 1 && overlaps(item, field)))
    .map(({ page, ...field }) => {
      const group = field.type === "radio" ? `radio ${field.name}` : undefined;
      const name = (group && names.get(group)) ?? freeName(field.name || FIELDS[field.type].name, taken, !field.name);
      taken.add(name);
      if (group) names.set(group, name);
      return { ...field, name, id: nextId(), sheet: page + 1, turn: 0 };
    });
}

/** A template's fields on the pages of another PDF, stretched if those have another size. `missing` counts the ones on pages it doesn't have. */
export function placeTemplate({ sizes, fields }: Template, sheets: Sheet[]) {
  const there = fields.filter(({ page }) => page < sheets.length);
  return {
    missing: fields.length - there.length,
    fields: there.map((field) => {
      const [across, down] = [0, 1].map((side) => sheets[field.page].size[side] / sizes[field.page][side]);
      const square = field.type === "check" || field.type === "radio" ? Math.min(across, down) : 0;
      return { ...field, x: field.x * across, y: field.y * down, w: field.w * (square || across), h: field.h * (square || down) };
    }),
  };
}

import type { Style } from "./type";
import type { Theme } from "./word-shapes";
import { attrs, kid, kids } from "./word-xml";

// Colors, fonts, lines and number formats in Excel files, the styles of its tables, and the colors that follow the numbers. Lengths are points.
export type Font = Style & { name: string; size: number; /** Missing when it's the usual one. */ color?: string; under?: boolean; strike?: boolean; /** Above (1) or below (-1) the row. */ raise?: number };
export type Line = { thick: number; color: string; kind: "solid" | "dashed" | "dotted" | "double" };
type Side = "top" | "right" | "bottom" | "left";
/** `across` and `down` are the lines between cells, in the style of a table. */
export type Sides = Partial<Record<Side | "across" | "down", Line>>;
export type Look = { font: Font; fill?: string; sides: Sides; format: string; align: string; upright: string; wrap: boolean; shrink: boolean; indent: number; turn: number };
/** What a table or a rule changes in the look of a cell. */
export type Extra = { font?: Partial<Font>; fill?: string; sides?: Sides; format?: string; bar?: { share: number; color: string } };
export type Range = { top: number; left: number; /** The first row and column after it. */ bottom: number; right: number };
export const isIn = ({ top, left, bottom, right }: Range, row: number, col: number) => row >= top && row < bottom && col >= left && col < right;

const PALETTE = "000000ffffffff000000ff000000ffffff00ff00ff00ffff".repeat(2) + "800000008000000080808000800080008080c0c0c08080809999ff993366ffffccccffff660066ff80800066ccccccff000080ff00ffffff0000ffff8000808000000080800000ff00ccffccffffccffccffff9999ccffff99cccc99ffffcc993366ff33cccc99cc00ffcc00ff9900ff6600666699969696003366339966003300333300993300993366333399333333";
const THEMED = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
const USUAL: Record<string, string> = { lt1: "ffffff", dk1: "000000", lt2: "eeece1", dk2: "1f497d", accent1: "4f81bd", accent2: "c0504d", accent3: "9bbb59", accent4: "8064a2", accent5: "4bacc6", accent6: "f79646", hlink: "0000ff", folHlink: "800080" };

const partsOf = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) || 0);
const hexOf = (parts: number[]) => `#${parts.map((part) => Math.round(Math.min(255, Math.max(0, part))).toString(16).padStart(2, "0")).join("")}`;
/** `share` of the second color in the first. */
export const mix = (one: string, other: string, share: number) => hexOf(partsOf(one).map((part, i) => part * (1 - share) + partsOf(other)[i] * share));
/** Lighter (up to 1) or darker (down to -1), as Excel does it: the color and its strength stay. */
function tinted(color: string, tint: number) {
  if (!tint) return color;
  const parts = partsOf(color).map((part) => part / 255);
  const [low, high] = [Math.min(...parts), Math.max(...parts)];
  const light = (low + high) / 2;
  const next = tint < 0 ? light * (1 + tint) : light * (1 - tint) + tint;
  const room = (value: number) => 1 - Math.abs(2 * value - 1); // how far apart its parts can be
  const grow = room(light) ? room(next) / room(light) : 0;
  return hexOf(parts.map((part) => (next + (part - light) * grow) * 255));
}

export function openLooks(sheet: Element | undefined, theme: Theme, formatOf: (id: number) => string | null) {
  const themed = (name: string) => `#${theme.colors[name] ?? USUAL[name]}`;
  const own = kids(kid(kid(sheet, "colors"), "indexedColors"), "rgbColor").map((one) => attrs(one).rgb?.slice(-6));
  function colorOf(one: Element | undefined): string | undefined {
    const { rgb, theme: place, indexed, tint } = attrs(one);
    const said = rgb ? `#${rgb.slice(-6).toLowerCase()}` : place ? themed(THEMED[Number(place)] ?? "dk1") : indexed && Number(indexed) < 64 ? `#${own[Number(indexed)] ?? PALETTE.slice(Number(indexed) * 6, Number(indexed) * 6 + 6)}` : undefined;
    return said && /^#[0-9a-f]{6}$/i.test(said) ? tinted(said, parseFloat(tint ?? "0") || 0) : undefined;
  }

  const isOn = (one: Element | undefined) => !!one && !/^(0|false|none)$/.test(attrs(one).val ?? "1");
  function fontOf(one: Element | undefined): Partial<Font> {
    const said = (name: string) => attrs(kid(one, name)).val as string | undefined;
    const scheme = said("scheme");
    const name = said("name") ?? said("rFont") ?? (scheme === "major" || scheme === "minor" ? theme.fonts[scheme].latin : undefined);
    const lift = { superscript: 1, subscript: -1 }[said("vertAlign") ?? ""];
    return {
      ...(name && { name, family: familyFor(name) }),
      ...(said("sz") && { size: parseFloat(said("sz")!) || 11 }),
      ...(kid(one, "color") && { color: colorOf(kid(one, "color")) }),
      ...(kid(one, "b") && { bold: isOn(kid(one, "b")) }),
      ...(kid(one, "i") && { italic: isOn(kid(one, "i")) }),
      ...(kid(one, "u") && { under: isOn(kid(one, "u")) }),
      ...(kid(one, "strike") && { strike: isOn(kid(one, "strike")) }),
      ...(lift && { raise: lift }),
    };
  }
  const SHARE: Record<string, number> = { gray125: 0.125, gray0625: 0.0625, lightGray: 0.25, mediumGray: 0.5, darkGray: 0.75 };
  /** `changes`: in rules and table styles, a plain fill is written the other way round. */
  function fillOf(one: Element | undefined, changes = false) {
    const steps = kids(kid(one, "gradientFill"), "stop").flatMap((stop) => colorOf(kid(stop, "color")) ?? []);
    if (steps.length) return mix(steps[0], steps.at(-1)!, 0.5);
    const pattern = kid(one, "patternFill");
    const kind = attrs(pattern).patternType ?? (changes && pattern ? "solid" : "none");
    const [front, back] = [colorOf(kid(pattern, "fgColor")), colorOf(kid(pattern, "bgColor"))];
    if (kind === "none") return undefined;
    if (kind === "solid") return changes ? (back ?? front) : front;
    return mix(back ?? "#ffffff", front ?? "#000000", SHARE[kind] ?? (/^light/.test(kind) ? 0.25 : 0.5));
  }
  function sidesOf(one: Element | undefined): Sides {
    const out: Sides = {};
    for (const [name, side] of [["top", "top"], ["right", "right"], ["end", "right"], ["bottom", "bottom"], ["left", "left"], ["start", "left"], ["horizontal", "across"], ["vertical", "down"]] as const) {
      const { style } = attrs(kid(one, name));
      if (!style || style === "none") continue;
      const thick = style === "hair" ? 0.25 : /^medium/.test(style) ? 1.4 : /thick|double/.test(style) ? 2.1 : 0.6;
      out[side] = { thick, color: colorOf(kid(kid(one, name), "color")) ?? "#000000", kind: style === "double" ? "double" : /dash/i.test(style) ? "dashed" : /dotted|hair/.test(style) ? "dotted" : "solid" };
    }
    return out;
  }

  const formats = new Map(kids(kid(sheet, "numFmts"), "numFmt").map((one) => [Number(attrs(one).numFmtId), attrs(one).formatCode]));
  const formatFor = (id: string | undefined) => formats.get(Number(id ?? 0)) ?? formatOf(Number(id ?? 0)) ?? "General";
  const fonts = kids(kid(sheet, "fonts"), "font").map(fontOf);
  const usual: Font = { name: "Calibri", family: "calibri", size: 11, bold: false, italic: false, ...fonts[0] };
  const fills = kids(kid(sheet, "fills"), "fill").map((one) => fillOf(one));
  const borders = kids(kid(sheet, "borders"), "border").map(sidesOf);
  const looks = kids(kid(sheet, "cellXfs"), "xf").map((one): Look => {
    const { numFmtId, fontId, fillId, borderId } = attrs(one);
    const { horizontal, vertical, wrapText, shrinkToFit, indent, textRotation } = attrs(kid(one, "alignment"));
    const font = { ...usual, color: undefined, ...fonts[Number(fontId ?? 0)] };
    if (font.color === usual.color) font.color = undefined;
    const align = horizontal ?? "general";
    return { font, fill: fills[Number(fillId ?? 0)], sides: borders[Number(borderId ?? 0)] ?? {}, format: formatFor(numFmtId), align, upright: vertical ?? "bottom", wrap: /^(1|true)$/.test(wrapText ?? "") || /^(justify|distributed)$/.test(align), shrink: /^(1|true)$/.test(shrinkToFit ?? ""), indent: parseFloat(indent ?? "0") || 0, turn: parseInt(textRotation ?? "0") || 0 };
  });
  if (!looks.length) looks.push({ font: { ...usual, color: undefined }, sides: {}, format: "General", align: "general", upright: "bottom", wrap: false, shrink: false, indent: 0, turn: 0 });
  const changes = kids(kid(sheet, "dxfs"), "dxf").map((one): Extra => {
    const fill = fillOf(kid(one, "fill"), true);
    const format = attrs(kid(one, "numFmt")).formatCode as string | undefined;
    return { font: fontOf(kid(one, "font")), ...(fill && { fill }), sides: sidesOf(kid(one, "border")), ...(format && { format }) };
  });

  /** The parts of a table style, from the one that gives way to the one that wins. */
  function tableStyle(name: string): Partial<Record<TablePart, Extra>> {
    const mine = kids(kid(sheet, "tableStyles"), "tableStyle").find((one) => attrs(one).name === name);
    if (mine) return Object.fromEntries(kids(mine, "tableStyleElement").map((one) => [attrs(one).type, changes[Number(attrs(one).dxfId)] ?? {}]));
    return builtIn(name, themed);
  }
  return { looks, usual: { ...usual, color: usual.color ?? "#000000" }, changes, colorOf, fontOf, tableStyle };
}

/** The most alike of our fonts. */
export const familyFor = (name: string): Style["family"] =>
  /courier|consolas|mono/i.test(name) ? "mono" : /times|serif|georgia|cambria|garamond|palatino|book|roman|nikosh|solaiman|kalpurush|vrinda|MJ$/i.test(name) && !/sans/i.test(name) ? "serif" : /calibri|carlito|candara|segoe|aptos/i.test(name) ? "calibri" : "sans";

export type TablePart = "wholeTable" | "firstColumnStripe" | "firstRowStripe" | "lastColumn" | "firstColumn" | "headerRow" | "totalRow";
export const TABLE_PARTS: TablePart[] = ["wholeTable", "firstColumnStripe", "firstRowStripe", "lastColumn", "firstColumn", "headerRow", "totalRow"];
/** The 60 table styles that come with Excel. A file only has their names. */
function builtIn(name: string, themed: (name: string) => string): Partial<Record<TablePart, Extra>> {
  const [, group, number] = /^TableStyle(Light|Medium|Dark)(\d+)$/.exec(name) ?? [];
  if (!group) return {};
  const [kind, shade] = [Math.floor((Number(number) - 1) / 7), (Number(number) - 1) % 7];
  const main = themed(shade ? `accent${shade}` : "dk1");
  const [white, black] = [themed("lt1"), themed("dk1")];
  const pale = (share: number) => (shade ? tinted(main, share) : tinted(white, share > 0.7 ? -0.15 : -0.35));
  const line = (color: string, thick = 0.6, style: Line["kind"] = "solid"): Line => ({ color, thick, kind: style });
  const around = (one: Line): Sides => ({ top: one, right: one, bottom: one, left: one });
  const every = (one: Line): Sides => ({ ...around(one), across: one, down: one });
  const bold = { bold: true };
  const onMain = { font: { bold: true, color: white }, fill: main };
  if (group === "Light") {
    if (kind === 0) return { wholeTable: { font: { color: shade ? tinted(main, -0.25) : black }, sides: { top: line(main), bottom: line(main) } }, headerRow: { font: bold, sides: { bottom: line(main) } }, totalRow: { font: bold, sides: { top: line(main) } }, firstColumn: { font: bold }, lastColumn: { font: bold }, firstRowStripe: { fill: pale(0.8) }, firstColumnStripe: { fill: pale(0.8) } };
    if (kind === 1) return { wholeTable: { sides: around(line(main)) }, headerRow: onMain, totalRow: { font: bold, sides: { top: line(main, 2.1, "double") } }, firstColumn: { font: bold }, lastColumn: { font: bold }, firstRowStripe: { sides: { top: line(main), bottom: line(main) } }, firstColumnStripe: { sides: { left: line(main), right: line(main) } } };
    return { wholeTable: { sides: every(line(main)) }, headerRow: { font: bold, sides: { bottom: line(main, 1.4) } }, totalRow: { font: bold, sides: { top: line(main, 2.1, "double") } }, firstColumn: { font: bold }, lastColumn: { font: bold }, firstRowStripe: { fill: pale(0.8) }, firstColumnStripe: { fill: pale(0.8) } };
  }
  if (group === "Medium") {
    const soft = line(shade ? tinted(main, 0.4) : tinted(black, 0.35));
    if (kind === 0) return { wholeTable: { sides: { ...around(soft), across: soft } }, headerRow: onMain, totalRow: { font: bold, sides: { top: line(main, 2.1, "double") } }, firstColumn: { font: bold }, lastColumn: { font: bold }, firstRowStripe: { fill: pale(0.8) }, firstColumnStripe: { fill: pale(0.8) } };
    if (kind === 1) return { wholeTable: { fill: pale(0.8), sides: every(line(white)) }, headerRow: { ...onMain, sides: { bottom: line(white, 2.1) } }, totalRow: { ...onMain, sides: { top: line(white, 2.1) } }, firstColumn: onMain, lastColumn: onMain, firstRowStripe: { fill: pale(0.6) }, firstColumnStripe: { fill: pale(0.6) } };
    if (kind === 2) return { wholeTable: { sides: { top: line(black, 1.4), bottom: line(black, 1.4) } }, headerRow: { ...onMain, sides: { top: line(black, 1.4), bottom: line(black, 1.4) } }, totalRow: { sides: { top: line(black, 2.1, "double") } }, firstColumn: onMain, lastColumn: onMain, firstRowStripe: { fill: tinted(white, -0.15) }, firstColumnStripe: { fill: tinted(white, -0.15) } };
    return { wholeTable: { fill: pale(0.8), sides: every(soft) }, headerRow: { font: bold }, totalRow: { font: bold, sides: { top: line(main, 1.4) } }, firstColumn: { font: bold }, lastColumn: { font: bold }, firstRowStripe: { fill: pale(0.6) }, firstColumnStripe: { fill: pale(0.6) } };
  }
  const dark = shade ? tinted(main, -0.25) : tinted(black, 0.25);
  if (kind === 0) return { wholeTable: { font: { color: white }, fill: shade ? main : tinted(black, 0.45) }, headerRow: { font: { bold: true, color: white }, fill: black, sides: { bottom: line(white, 1.4) } }, totalRow: { font: { bold: true, color: white }, fill: shade ? tinted(main, -0.5) : tinted(black, 0.15), sides: { top: line(white, 1.4) } }, firstColumn: { font: { bold: true, color: white }, fill: dark }, lastColumn: { font: { bold: true, color: white }, fill: dark }, firstRowStripe: { fill: dark }, firstColumnStripe: { fill: dark } };
  const [base, head] = shade ? [`accent${shade * 2 - 1}`, `accent${shade * 2}`].map(themed) : [tinted(white, -0.15), black];
  return { wholeTable: { fill: shade ? tinted(base, 0.8) : base }, headerRow: { font: { bold: true, color: white }, fill: head }, totalRow: { font: bold, sides: { top: line(black, 2.1, "double") } }, firstColumn: { font: bold }, lastColumn: { font: bold }, firstRowStripe: { fill: shade ? tinted(base, 0.6) : tinted(white, -0.35) }, firstColumnStripe: { fill: shade ? tinted(base, 0.6) : tinted(white, -0.35) } };
}

/** Later ones win. */
export const joined = (one: Extra, other: Extra | undefined): Extra => (other ? { ...one, ...other, font: { ...one.font, ...other.font }, sides: { ...one.sides, ...other.sides } } : one);

type Worth = number | string | boolean | undefined;
type Rule = { ranges: Range[]; stop: boolean; extra: (row: number, col: number) => Extra | undefined };
/** The colors that follow the numbers. `left` is how many rules need more than that, such as a formula. */
export function rulesIn(sheet: Element, { changes, colorOf }: Pick<ReturnType<typeof openLooks>, "changes" | "colorOf">, rangesOf: (text: string) => Range[], worth: (row: number, col: number) => Worth, all: (ranges: Range[]) => Worth[]) {
  let left = 0;
  const rules = kids(sheet, "conditionalFormatting").flatMap((block) => {
    const ranges = rangesOf((attrs(block).sqref ?? "").replaceAll(" ", ","));
    return kids(block, "cfRule").flatMap((one): (Rule & { order: number })[] => {
      const extra = ranges.length ? extraOf(one, ranges) : undefined;
      if (!extra) left++;
      const { priority, stopIfTrue } = attrs(one);
      return extra ? [{ ranges, order: Number(priority) || 0, stop: stopIfTrue === "1", extra }] : [];
    });
  });
  return { rules: rules.sort((a, b) => a.order - b.order) as Rule[], left };

  function extraOf(one: Element, ranges: Range[]): Rule["extra"] | undefined {
    const said = attrs(one);
    const change = changes[Number(said.dxfId)];
    let list: number[] | undefined;
    const numbers = () => (list ??= all(ranges).filter((value) => typeof value === "number").sort((a, b) => a - b));
    const when = (test: (value: Worth, row: number, col: number) => boolean): Rule["extra"] | undefined => change && ((row, col) => (test(worth(row, col), row, col) ? change : undefined));
    const words = (value: Worth) => String(value ?? "").toLowerCase();
    const text = (said.text ?? "").toLowerCase();
    /** A number, a text or a cell in a rule. Anything else needs Excel. */
    const operands = kids(one, "formula").map(({ textContent }) => {
      const formula = textContent!.trim();
      if (/^-?[\d.]+(e[+-]?\d+)?$/i.test(formula)) return () => parseFloat(formula);
      const quoted = /^"((?:[^"]|"")*)"$/.exec(formula);
      if (quoted) return () => quoted[1].replaceAll('""', '"');
      const fixed = /^(\$?)[A-Z]{1,3}(\$?)\d+$/.exec(formula);
      if (!fixed) return undefined;
      const [{ top, left }] = rangesOf(formula);
      return (row: number, col: number) => worth(fixed[2] ? top : top + row - ranges[0].top, fixed[1] ? left : left + col - ranges[0].left);
    });
    /** Where a step of a color scale or a bar is, among the numbers. */
    const stepOf = (step: Element) => {
      const { type, val } = attrs(step);
      const [low, high] = [numbers()[0], numbers().at(-1)!];
      const value = parseFloat(val ?? "0");
      if (type === "max") return high;
      if (type === "num") return value;
      if (type === "percent") return low + ((high - low) * value) / 100;
      if (type !== "percentile") return low;
      const at = ((numbers().length - 1) * value) / 100;
      return numbers()[Math.floor(at)] + (numbers()[Math.ceil(at)] - numbers()[Math.floor(at)]) * (at % 1);
    };
    switch (said.type) {
      case "cellIs": {
        const [a, b] = operands;
        if (!a || (/etween/.test(said.operator ?? "") && !b)) return undefined;
        return when((value, row, col) => {
          const [first, second] = [a(row, col), b?.(row, col)];
          const same = typeof value === "string" || typeof first === "string" ? words(value) === words(first) : (value ?? 0) === (first ?? 0);
          if (said.operator === "equal") return same;
          if (said.operator === "notEqual") return !same;
          if (value === undefined || typeof value !== typeof first) return typeof value === "string" && typeof first === "number" && /^greater/.test(said.operator ?? ""); // to Excel, a text is more than any number
          const inside = value >= first! && value <= second!;
          return { greaterThan: value > first!, greaterThanOrEqual: value >= first!, lessThan: value < first!, lessThanOrEqual: value <= first!, between: inside, notBetween: !inside }[said.operator ?? ""] ?? false;
        });
      }
      case "containsText": return when((value) => words(value).includes(text));
      case "notContainsText": return when((value) => !words(value).includes(text));
      case "beginsWith": return when((value) => words(value).startsWith(text));
      case "endsWith": return when((value) => words(value).endsWith(text));
      case "containsBlanks": return when((value) => !words(value).trim());
      case "notContainsBlanks": return when((value) => !!words(value).trim());
      case "containsErrors": return when((value) => /^#(\w|\/)+[!?]?$/.test(String(value ?? "")));
      case "notContainsErrors": return when((value) => !/^#(\w|\/)+[!?]?$/.test(String(value ?? "")));
      case "duplicateValues":
      case "uniqueValues": {
        let counts: Map<string, number> | undefined;
        return when((value) => {
          if (!counts) for (const each of ((counts = new Map()), all(ranges))) counts.set(words(each), (counts.get(words(each)) ?? 0) + 1);
          return value !== undefined && counts.get(words(value))! > 1 === (said.type === "duplicateValues");
        });
      }
      case "top10":
        return when((value) => {
          const count = Math.max(1, said.percent === "1" ? Math.floor((numbers().length * Number(said.rank)) / 100) : Number(said.rank));
          return typeof value === "number" && (said.bottom === "1" ? value <= (numbers()[count - 1] ?? Infinity) : value >= (numbers().at(-count) ?? -Infinity));
        });
      case "aboveAverage": {
        const [below, equal, away] = [said.aboveAverage === "0", said.equalAverage === "1", Number(said.stdDev ?? 0)];
        let edge: number | undefined;
        return when((value) => {
          if (edge === undefined) {
            const middle = numbers().reduce((sum, each) => sum + each, 0) / numbers().length;
            edge = middle + (below ? -away : away) * Math.sqrt(numbers().reduce((sum, each) => sum + (each - middle) ** 2, 0) / Math.max(1, numbers().length - 1));
          }
          return typeof value === "number" && ((equal && value === edge) || (below ? value < edge : value > edge));
        });
      }
      case "colorScale": {
        const scale = kid(one, "colorScale");
        const [steps, colors] = [kids(scale, "cfvo"), kids(scale, "color").map((color) => colorOf(color) ?? "#ffffff")];
        if (steps.some((step) => attrs(step).type === "formula") || steps.length !== colors.length) return undefined;
        return (row, col) => {
          const value = worth(row, col);
          if (typeof value !== "number") return undefined;
          const at = steps.map(stepOf);
          const next = at.findIndex((step) => value <= step);
          if (next < 1) return { fill: next ? colors.at(-1)! : colors[0] };
          return { fill: mix(colors[next - 1], colors[next], (value - at[next - 1]) / (at[next] - at[next - 1] || 1)) };
        };
      }
      case "dataBar": {
        const bar = kid(one, "dataBar");
        const steps = kids(bar, "cfvo");
        const color = mix(colorOf(kid(bar, "color")) ?? "#638ec6", "#ffffff", 0.3);
        if (steps.length !== 2 || steps.some((step) => attrs(step).type === "formula")) return undefined;
        const [least, most] = kid(one, "extLst") ? [0, 1] : [parseFloat(attrs(bar).minLength ?? "10") / 100, parseFloat(attrs(bar).maxLength ?? "90") / 100];
        return (row, col) => {
          const value = worth(row, col);
          if (typeof value !== "number") return undefined;
          let [low, high] = steps.map(stepOf);
          if (kid(one, "extLst") && attrs(steps[0]).type === "min") low = Math.min(0, low); // since Excel 2010, bars start at zero
          const share = Math.min(1, Math.max(0, (value - low) / (high - low || 1)));
          return { bar: { share: least + share * (most - least), color } }; // shortcut: bars for numbers below zero grow from the left too, draw them the other way when someone has such a file
        };
      }
      default:
        return undefined;
    }
  }
}

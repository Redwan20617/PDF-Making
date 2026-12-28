import { strToU8, zipSync, type Zippable } from "fflate";
import { readBijoy } from "./bijoy";
import { isBijoy } from "./office";
import { readXml, unpack } from "./office-file";
import { PdfError } from "./pdf/error";
import { themeOf } from "./word-shapes";
import { attrs, kid, kids } from "./word-xml";

// Turns the old Bangla text of a Word file into Unicode. Only text in an old font changes; everything else stays as it is in the file.
export type FromBijoy = {
  blob: Blob;
  /** The paragraphs that changed, as they read now. */
  text: string;
  /** Numbers that Word counts itself were Bangla only because of the old font. */
  counted: boolean;
  /** Charts, diagrams or WordArt still use an old font. */
  drawn: boolean;
};

/** How text looks, as far as it matters here. For Bangla, Word uses the font "cs" and the values whose names end in "Cs". */
type Look = Partial<Record<(typeof FONTS)[number][0] | (typeof PAIRS)[number] | `${(typeof PAIRS)[number]}Cs`, string>>;
const FONTS = [["ascii", "asciiTheme"], ["hAnsi", "hAnsiTheme"], ["cs", "cstheme"]] as const;
const PAIRS = ["b", "i", "sz"] as const;
/** The order that Word asks for. */
const ORDER = "rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath".split(" ");
/** Between two halves of a word, these leave no gap. */
const UNSEEN = /^(r|lastRenderedPageBreak|proofErr|bookmark(Start|End)|commentRange(Start|End)|ins|del|move(From|To)|smartTag|hyperlink|sdt|sdtContent|customXml)$/;
const COUNTS = /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/i;

const within = (from: Element, name: string) => [...from.getElementsByTagNameNS("*", name)];
const around = (one: Element, name: string) => {
  let up = one.parentElement;
  while (up && up.localName !== name) up = up.parentElement;
  return up ?? undefined;
};
function setValues(one: Element, values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) one.setAttributeNS(one.namespaceURI, one.prefix ? `${one.prefix}:${name}` : name, value);
}
const add = (like: Element, name: string) => like.ownerDocument.createElementNS(like.namespaceURI, like.prefix ? `${like.prefix}:${name}` : name);
/** Bangla letters use the font "cs". One that a theme or a language chooses would win from it. */
function setFont(rFonts: Element, names: string[], font: string) {
  setValues(rFonts, Object.fromEntries([...names, "cs"].map((name) => [name, font])));
  for (const { name, localName } of [...rFonts.attributes]) if (localName === "hint" || FONTS.some(([word, way]) => way === localName && (word === "cs" || names.includes(word)))) rFonts.removeAttribute(name);
}
/** Gives a set of text properties one more, in its place. */
function put(rPr: Element, name: string, values: Record<string, string> = {}) {
  const place = ORDER.indexOf(name);
  const one = kid(rPr, name) ?? rPr.insertBefore(add(rPr, name), [...rPr.children].find(({ localName }) => ORDER.indexOf(localName) > place || !ORDER.includes(localName)) ?? null);
  setValues(one, values);
  return one;
}

export async function wordFromBijoy(file: File, font: string): Promise<FromBijoy> {
  const parts = unpack(new Uint8Array(await file.arrayBuffer()), "Word", true);
  const roots = new Map(Object.keys(parts).filter((name) => /\.xml$/i.test(name)).flatMap((name) => {
    const root = readXml(parts[name]);
    return root ? [[name, root] as const] : [];
  }));
  if (![...roots.values()].some(({ localName }) => localName === "document")) throw new PdfError("This file is damaged, or isn't really a Word file.");
  const before = new Map([...roots].map(([name, root]) => [name, root.outerHTML]));
  const themes = [...roots.values()].filter(({ localName }) => localName === "theme");
  const folderOf = (name: string) => name.replace(/[^/]*$/, "");

  /** The way each part's text looks, with everything it takes from styles. */
  function looks(folder: string) {
    const theme = themeOf(themes[0]);
    const lookOf = (rPr: Element | undefined): Look => {
      const fonts = attrs(kid(rPr, "rFonts"));
      const out: Look = {};
      for (const [name, way] of FONTS) {
        const value = (fonts[way] && theme.fonts[/^major/.test(fonts[way]) ? "major" : "minor"][name === "cs" ? "cs" : "latin"]) || fonts[name];
        if (value) out[name] = value;
      }
      for (const name of PAIRS.flatMap((name) => [name, `${name}Cs`] as const)) {
        const one = kid(rPr, name);
        const { val = "1" } = attrs(one);
        if (one) out[name] = /^(false|off)$/.test(val) ? "0" : /^(true|on)$/.test(val) ? "1" : val;
      }
      return out;
    };
    const sheet = [...roots].find(([name, { localName }]) => localName === "styles" && folderOf(name) === folder)?.[1];
    const styles = new Map(kids(sheet, "style").map((one) => [attrs(one).styleId, one]));
    const usual = (type: string) => kids(sheet, "style").find((one) => attrs(one).type === type && /^(1|true|on)$/.test(attrs(one).default ?? ""));
    const defaults = lookOf(kid(kid(kid(sheet, "docDefaults"), "rPrDefault"), "rPr"));
    const known = new Map<Element, { look: Look; numbered: boolean }>();
    /** What a style says, with what it takes from others. */
    const chain = (one: Element | undefined, seen: Element[] = []): { look: Look; numbered: boolean } => {
      if (!one || seen.includes(one)) return { look: {}, numbered: false };
      if (!known.has(one)) {
        const base = chain(styles.get(attrs(kid(one, "basedOn")).val), [...seen, one]);
        known.set(one, { look: { ...base.look, ...lookOf(kid(one, "rPr")) }, numbered: base.numbered || !!kid(kid(one, "pPr"), "numPr") });
      }
      return known.get(one)!;
    };
    const paragraphs = new Map<Element, { look: Look; numbered: boolean }>();
    const ofParagraph = (p: Element) => {
      if (!paragraphs.has(p)) {
        const table = kid(around(p, "tbl"), "tblPr");
        const own = kid(p, "pPr");
        const style = chain(styles.get(attrs(kid(own, "pStyle")).val) ?? usual("paragraph"));
        paragraphs.set(p, { look: { ...defaults, ...(table && chain(styles.get(attrs(kid(table, "tblStyle")).val) ?? usual("table")).look), ...style.look }, numbered: style.numbered || !!kid(own, "numPr") });
      }
      return paragraphs.get(p)!;
    };
    /** `one` is a piece of text, or the sign at the end of a paragraph. */
    const lookAt = (p: Element, one: Element | undefined) => {
      const rPr = kid(one, "rPr");
      return { ...ofParagraph(p).look, ...chain(styles.get(attrs(kid(rPr, "rStyle")).val)).look, ...lookOf(rPr) };
    };
    return { lookOf, lookAt, numbered: (p: Element) => ofParagraph(p).numbered };
  }

  /** Word uses one font for plain Latin letters, and another when there are only others, such as "‡". */
  const isOld = (look: Look, text = "a") => isBijoy((/^[^!-~]*[^\0-\x7f][^!-~]*$/.test(text) ? look.hAnsi : look.ascii) ?? "");
  const lines: string[] = [];
  const changed: { run: Element; p: Element; folder: string }[] = [];
  let counted = false;
  const main = [...roots].sort(([, a], [, b]) => Number(b.localName === "document") - Number(a.localName === "document"));
  for (const [folder, group] of Map.groupBy(main.filter(([, { localName }]) => localName !== "theme"), ([name]) => folderOf(name))) {
    const { lookOf, lookAt, numbered } = looks(folder);
    for (const [, root] of group) {
      for (const p of within(root, "p")) {
        if (p.namespaceURI !== root.namespaceURI) continue; // of a drawing
        let [chunk, line, any]: [Element[], string, boolean] = [[], "", false];
        const flush = () => {
          if (!chunk.length) return;
          const texts = chunk.map(({ textContent }) => textContent ?? "");
          const now = texts.map(() => "");
          let [at, end] = [0, texts[0].length];
          for (const { text, from } of readBijoy(texts.join(""))) {
            while (from >= end) end += texts[++at].length;
            now[at] += text;
          }
          chunk.forEach((one, i) => {
            one.textContent = now[i];
            one.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
            if (one.localName === "t") line += now[i];
          });
          any ||= now.some((text) => text.trim());
          chunk = [];
        };
        const walk = (from: Element) => {
          for (const one of [...from.children]) {
            const { localName: name } = one;
            if (one.namespaceURI !== p.namespaceURI) flush();
            else if (/^(p|\w+Pr)$/.test(name)) continue; // properties, or a paragraph in a text box, which is read by itself
            else if (name === "t" || name === "delText" || name === "sym") {
              const { font: own, char = "" } = attrs(one);
              const text = name === "sym" ? String.fromCharCode(parseInt(char, 16) || 32) : (one.textContent ?? "");
              const look = lookAt(p, from);
              if (!text) continue;
              if (name === "sym" ? !isBijoy(own ?? "") : !isOld(look, text)) {
                flush();
                if (name !== "delText") line += name === "t" ? text : "";
                continue;
              }
              let old = one;
              if (name === "sym") {
                old = add(one, "t");
                old.textContent = text;
                one.replaceWith(old);
              }
              if (chunk[0] && chunk[0].localName !== old.localName) flush();
              chunk.push(old);
              if (changed.at(-1)?.run !== from) changed.push({ run: from, p, folder });
              continue;
            } else if (!UNSEEN.test(name)) {
              flush();
              if (from.localName === "r" && /^(tab|br|cr)$/.test(name)) line += name === "tab" ? "\t" : "\n";
              if (/^(footnote|endnote)(Reference|Ref)$/.test(name) || (name === "instrText" && COUNTS.test(one.textContent ?? ""))) counted ||= isOld(lookAt(p, from));
              if (name === "fldSimple" && COUNTS.test(attrs(one).instr ?? "")) counted ||= isOld(lookAt(p, kid(one, "r")));
            }
            walk(one);
          }
        };
        walk(p);
        flush();
        if (numbered(p) && isOld(lookAt(p, kid(p, "pPr")))) counted = true;
        if (any && line.trim() && !around(p, "Fallback")) lines.push(line.trim());
      }
      // The numbers of lists, and the signs around them
      if (root.localName === "numbering") {
        for (const level of within(root, "lvl")) {
          const own = lookOf(kid(level, "rPr"));
          const old = isOld(own);
          const text = kid(level, "lvlText");
          if (!text || !(old || (!own.ascii && attrs(text).val?.includes("|")))) continue;
          if (old && !/^(bullet|none)$/.test(attrs(kid(level, "numFmt")).val ?? "")) counted = true;
          setValues(text, { val: (attrs(text).val ?? "").replace(/%\d|[^%]+/g, (piece) => (/^%\d/.test(piece) ? piece : old ? readBijoy(piece).map(({ text }) => text).join("") : piece.replaceAll("|", "।"))) });
        }
      }
    }
  }
  if (!changed.length) throw new PdfError("There's no text in an old Bangla font such as SutonnyMJ in this file, so there's nothing to change.");

  // The new font takes the place of the old ones, also in styles.
  for (const root of roots.values()) {
    if (root.localName === "theme") for (const one of within(root, "latin")) if (around(one, "fontScheme") && isBijoy(attrs(one).typeface ?? "")) for (const each of [one, kid(one.parentElement, "cs")]) each?.setAttribute("typeface", font);
    for (const one of within(root, "rFonts")) {
      const old = Object.entries(attrs(one)).filter(([name, value]) => /^(ascii|hAnsi|cs|eastAsia)$/.test(name) && isBijoy(value));
      if (!old.length) continue;
      setFont(one, old.map(([name]) => name), font);
      const rPr = one.parentElement!;
      for (const name of PAIRS) if (kid(rPr, name)) put(rPr, `${name}Cs`, { val: attrs(kid(rPr, name)).val ?? "1" });
    }
  }
  // What the old text got from the values for Latin letters, Bangla letters get from those of their own.
  const now = new Map<string, ReturnType<typeof looks>>();
  for (const { run, p, folder } of changed) {
    if (!now.has(folder)) now.set(folder, looks(folder));
    const look = now.get(folder)!.lookAt(p, run);
    const usual = { b: "0", i: "0", sz: "20" };
    const wrong = PAIRS.filter((name) => (look[name] ?? usual[name]) !== (look[`${name}Cs`] ?? usual[name]));
    if (look.cs === font && look.ascii === font && !wrong.length) continue;
    const rPr = kid(run, "rPr") ?? run.insertBefore(add(run, "rPr"), run.firstChild);
    setFont(put(rPr, "rFonts"), ["ascii", "hAnsi"], font);
    for (const name of wrong) put(rPr, `${name}Cs`, { val: look[name] ?? usual[name] });
  }

  let drawn = false;
  for (const [name, root] of roots) {
    const text = root.outerHTML;
    if (text !== before.get(name)) parts[name] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${text}`);
    if (root.localName !== "fonts") drawn ||= [...text.matchAll(/(?:typeface="|font-family:\s*(?:&quot;|')?)([^"&';]+)/g)].some(([, name]) => isBijoy(name.trim()));
  }
  const packed = zipSync(Object.fromEntries(Object.entries(parts).filter(([name]) => !name.endsWith("/")).map(([name, bytes]): [string, Zippable[string]] => [name, [bytes, { level: /\.(xml|rels)$/i.test(name) ? 6 : 0 }]])));
  return { blob: new Blob([packed as Uint8Array<ArrayBuffer>], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), text: lines.join("\n"), counted, drawn };
}

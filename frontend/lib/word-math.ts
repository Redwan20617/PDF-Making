import { attrs, kid, kids, safe } from "./word-xml";

/** A formula of a Word file as HTML: fractions, roots and small letters in their places. */
export function mathOf(one: Element): string {
  const all = (from: Element | undefined) => [...(from?.children ?? [])].map(mathOf).join("");
  const part = (name: string) => all(kid(one, name));
  const sign = (name: string, usual: string) => {
    const said = kid(kid(one, `${one.localName}Pr`), name);
    return said ? safe(attrs(said).val ?? "") : usual;
  };
  const isOff = (name: string) => /^(1|on|true)$/.test(attrs(kid(kid(one, `${one.localName}Pr`), name)).val ?? (kid(kid(one, `${one.localName}Pr`), name) ? "1" : "0"));
  const small = (html: string, up: number) => `<span style="font-size:70%;line-height:0;vertical-align:${up}em">${html}</span>`;
  /** Things under each other, such as a fraction. */
  const stack = (rows: string[], more = "") => `<span style="display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;line-height:1.2;text-indent:0;margin:0 .1em;${more}">${rows.map((row) => `<span>${row}</span>`).join("")}</span>`;
  switch (one.localName) {
    case "r": {
      const text = safe(kids(one, "t").map((each) => each.textContent).join(""));
      const { val } = attrs(kid(kid(one, "rPr"), "sty"));
      return kid(kid(one, "rPr"), "nor") || val === "p" || val === "b" ? text : text.replace(/\p{L}+/gu, "<i>$&</i>");
    }
    case "f": {
      if (sign("type", "bar") === "lin") return `${part("num")}/${part("den")}`;
      const bar = sign("type", "bar") !== "noBar";
      return `<span style="display:inline-flex;flex-direction:column;vertical-align:middle;text-align:center;line-height:1.2;text-indent:0;margin:0 .12em"><span style="padding:0 .15em;${bar ? "border-bottom:.6pt solid" : ""}">${part("num")}</span><span style="padding:0 .15em">${part("den")}</span></span>`;
    }
    case "sSup":
      return part("e") + small(part("sup"), 0.55);
    case "sSub":
      return part("e") + small(part("sub"), -0.25);
    case "sSubSup":
      return part("e") + stack([part("sup"), part("sub")], "font-size:70%;margin:0");
    case "sPre":
      return stack([part("sup"), part("sub")], "font-size:70%;margin:0") + part("e");
    case "rad":
      return `${isOff("degHide") ? "" : small(part("deg"), 0.5)}√<span style="display:inline-block;border-top:.6pt solid;line-height:1.2;text-indent:0;padding:0 .1em">${part("e")}</span>`;
    case "nary": {
      const [big, under, over] = [`<span style="font-size:150%;line-height:1">${sign("chr", "∫")}</span>`, isOff("subHide") ? "" : part("sub"), isOff("supHide") ? "" : part("sup")];
      const beside = sign("limLoc", sign("chr", "∫") === "∫" ? "subSup" : "undOvr") === "subSup";
      return (beside ? big + stack([over, under], "font-size:70%;margin:0") : stack([`<span style="font-size:70%">${over}</span>`, big, `<span style="font-size:70%">${under}</span>`])) + part("e");
    }
    case "d": {
      const [open, close] = [sign("begChr", "("), sign("endChr", ")")];
      const tall = [...one.getElementsByTagNameNS("*", "f"), ...one.getElementsByTagNameNS("*", "m")].length > 0;
      const mark = (text: string) => (tall && text ? `<span style="font-size:190%;line-height:0;vertical-align:-.18em">${text}</span>` : text);
      return mark(open) + kids(one, "e").map(all).join(sign("sepChr", "|")) + mark(close);
    }
    case "func":
      return `${part("fName")}\u2009${part("e")}`;
    case "limLow":
      return stack([part("e"), `<span style="font-size:70%">${part("lim")}</span>`]);
    case "limUpp":
      return stack([`<span style="font-size:70%">${part("lim")}</span>`, part("e")]);
    case "acc":
      return part("e") + sign("chr", "\u0302");
    case "bar":
      return `<span style="display:inline-block;line-height:1.2;text-indent:0;border-${sign("pos", "bot") === "top" ? "top" : "bottom"}:.6pt solid">${part("e")}</span>`;
    case "borderBox":
      return `<span style="display:inline-block;line-height:1.2;text-indent:0;border:.6pt solid;padding:0 .2em">${part("e")}</span>`;
    case "m":
      return `<span style="display:inline-table;vertical-align:middle;line-height:1.3;text-indent:0">${kids(one, "mr").map((row) => `<span style="display:table-row">${kids(row, "e").map((cell) => `<span style="display:table-cell;padding:0 .3em;text-align:center">${all(cell)}</span>`).join("")}</span>`).join("")}</span>`;
    case "eqArr":
      return stack(kids(one, "e").map(all), "align-items:flex-start");
    default:
      return /Pr$/.test(one.localName) ? "" : all(one);
  }
}

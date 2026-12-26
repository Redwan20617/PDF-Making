import { decodePDFRawStream, PDFArray, PDFDict, PDFHexString, PDFName, PDFObjectParser, PDFRawStream, PDFRef, PDFStream, PDFString, type PDFContext, type PDFPage } from "@cantoo/pdf-lib";

type Span = { start: number; end: number };
/** One command that writes text. */
export type Show = Span & {
  operator: string;
  /** The operands of the command. */
  operands: Span[];
  /** The letters as the font numbers them. */
  codes: Uint8Array;
  /** The font's name in the page's list. */
  font?: string;
  /** Text stored next to the letters for readers that copy or search, such as Bangla in its spoken order. */
  actual?: Span & { text: string };
};

const SPACE = new Set([0, 9, 10, 12, 13, 32]);
const DELIMITER = new Set([..."()<>[]{}/%"].map((char) => char.charCodeAt(0)));
const code = (char: string) => char.charCodeAt(0);
const isWord = (byte: number | undefined) => byte !== undefined && !SPACE.has(byte) && !DELIMITER.has(byte);

/** Finds every command that writes text in a page's contents, in order. Text inside embedded forms isn't included. */
export function findShows(bytes: Uint8Array, context: PDFContext): Show[] {
  const text = ({ start, end }: Span) => String.fromCharCode(...bytes.subarray(start, Math.min(end, start + 64)));
  const parse = ({ start, end }: Span) => PDFObjectParser.forBytes(bytes.subarray(start, end), context).parseObject();

  function skipSpace(at: number) {
    while (at < bytes.length && (SPACE.has(bytes[at]) || bytes[at] === code("%"))) {
      if (bytes[at] === code("%")) while (at < bytes.length && bytes[at] !== 10 && bytes[at] !== 13) at++;
      else at++;
    }
    return at;
  }
  /** Where the value or word that starts at `at` ends. */
  function endOf(at: number): number {
    const byte = bytes[at];
    const inside = (from: number, closes: (at: number) => boolean, length: number) => {
      for (at = skipSpace(from); at < bytes.length && !closes(at); at = skipSpace(at)) at = endOf(at);
      return Math.min(at + length, bytes.length);
    };
    if (byte === code("(")) {
      let depth = 0;
      for (; at < bytes.length; at++) {
        if (bytes[at] === code("\\")) at++;
        else if (bytes[at] === code("(")) depth++;
        else if (bytes[at] === code(")") && --depth === 0) return at + 1;
      }
      return at;
    }
    if (byte === code("<") && bytes[at + 1] === code("<")) return inside(at + 2, (i) => bytes[i] === code(">") && bytes[i + 1] === code(">"), 2);
    if (byte === code("<")) return (bytes.indexOf(code(">"), at) + 1 || bytes.length);
    if (byte === code("[")) return inside(at + 1, (i) => bytes[i] === code("]"), 1);
    let end = at + 1;
    if (byte === code("/") || isWord(byte)) while (isWord(bytes[end])) end++;
    return end;
  }
  /** The end of a picture stored between other commands: EI on its own, followed by something readable. */
  function endOfPicture(at: number) {
    for (; at < bytes.length; at++) {
      if (bytes[at] !== code("E") || bytes[at + 1] !== code("I") || !SPACE.has(bytes[at - 1]) || isWord(bytes[at + 2])) continue;
      if (bytes.subarray(at + 2, at + 12).every((byte) => SPACE.has(byte) || (byte > 31 && byte < 127))) return at + 2;
    }
    return at;
  }

  const shows: Show[] = [];
  const fonts: (string | undefined)[] = [];
  const marks: Show["actual"][] = [];
  let font: string | undefined;
  let operands: Span[] = [];
  for (let start = skipSpace(0); start < bytes.length; start = skipSpace(start)) {
    const end = endOf(start);
    const span = { start, end };
    start = end;
    if (!isWord(bytes[span.start]) || /^([-+.\d].*|true|false|null)$/.test(text(span))) {
      operands.push(span);
      continue;
    }
    const operator = text(span);
    const last = operands.at(-1);
    if (operator === "q") fonts.push(font);
    else if (operator === "Q") font = fonts.length ? fonts.pop() : font;
    else if (operator === "Tf" && operands.length > 1) font = (parse(operands.at(-2)!) as PDFName).decodeText?.();
    else if (operator === "BMC") marks.push(undefined);
    else if (operator === "BDC") {
      const properties = last && text(last).startsWith("<<") ? parse(last) : undefined;
      const actual = properties instanceof PDFDict ? properties.lookup(PDFName.of("ActualText")) : undefined;
      marks.push(actual instanceof PDFString || actual instanceof PDFHexString ? { ...last!, text: actual.decodeText() } : undefined);
    } else if (operator === "EMC") marks.pop();
    else if (operator === "BI") {
      while (start < bytes.length && text({ start, end: start + 2 }) !== "ID") start = skipSpace(endOf(start));
      start = endOfPicture(start + 3);
    } else if (["Tj", "TJ", "'", '"'].includes(operator) && last) {
      const value = parse(last);
      const parts = (value instanceof PDFArray ? value.asArray() : [value]).flatMap((part) => (part instanceof PDFString || part instanceof PDFHexString ? [part.asBytes()] : []));
      const codes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
      parts.reduce((at, part) => (codes.set(part, at), at + part.length), 0);
      shows.push({ start: operands[0].start, end, operator, operands, codes, font, actual: marks.find(Boolean) });
    }
    operands = [];
  }
  return shows;
}

/** Takes commands out of a page's contents. `gaps` says how far each one moved the next letters, in thousandths of the font size, so that those stay where they are. */
export function withoutShows(bytes: Uint8Array, context: PDFContext, gaps: Map<number, number>) {
  const encode = (text: string) => new TextEncoder().encode(text);
  const swaps = new Map<number, { end: number; by: Uint8Array }>();
  findShows(bytes, context).forEach(({ start, end, operator, operands, actual }, index) => {
    const gap = gaps.get(index);
    if (gap === undefined) return;
    const raw = (span: Span) => new TextDecoder("latin1").decode(bytes.subarray(span.start, span.end));
    const before = operator === "'" ? "T* " : operator === '"' ? `${raw(operands[0])} Tw ${raw(operands[1])} Tc T* ` : "";
    swaps.set(start, { end, by: encode(`${before}[${(-gap).toFixed(2)}] TJ`) });
    if (!actual) return;
    const properties = PDFObjectParser.forBytes(bytes.subarray(actual.start, actual.end), context).parseObject() as PDFDict;
    properties.delete(PDFName.of("ActualText"));
    swaps.set(actual.start, { end: actual.end, by: encode(properties.toString()) });
  });
  const parts: Uint8Array[] = [];
  let at = 0;
  for (const [start, { end, by }] of [...swaps].sort(([a], [b]) => a - b)) {
    parts.push(bytes.subarray(at, start), by);
    at = end;
  }
  return join([...parts, bytes.subarray(at)]);
}

function join(parts: Uint8Array[]) {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((at, part) => (result.set(part, at), at + part.length), 0);
  return result;
}

/** A page's drawing commands as one piece. */
export function readContents(page: PDFPage) {
  const { node, doc } = page;
  const contents = node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((part) => doc.context.lookup(part)) : [contents];
  return join(streams.flatMap((stream) => (stream instanceof PDFStream ? [stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents(), Uint8Array.of(10)] : [])));
}

/** Replaces a page's drawing commands. The old ones leave the file, unless another page uses them too. */
export function writeContents(page: PDFPage, bytes: Uint8Array) {
  const { node, doc } = page;
  const key = PDFName.of("Contents");
  const refs = ({ node: leaf }: PDFPage) => {
    const list = leaf.Contents();
    return [leaf.get(key), ...(list instanceof PDFArray ? list.asArray() : [])].filter((ref) => ref instanceof PDFRef);
  };
  const old = refs(page);
  node.set(key, doc.context.register(doc.context.flateStream(bytes)));
  const used = new Set(doc.getPages().flatMap(refs));
  for (const ref of old) if (!used.has(ref)) doc.context.delete(ref);
}

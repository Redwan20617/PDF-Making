import { zipSync, strToU8 } from "fflate";
import { wordsOf, type Block, type Grid, type Run, type Sheet, type Structure } from "./structure";
import { rowsIn } from "./tables";

/** Whether a text is mostly Bangla, which decides the voice of a screen reader. */
const languageOf = (sheets: Sheet[]) => {
  const text = sheets.flatMap(({ blocks }) => blocks.map((block) => ("runs" in block ? wordsOf(block.runs) : ""))).join("");
  const count = (letters: RegExp) => text.match(letters)?.length ?? 0;
  return count(/[\u0980-\u09ff]/g) > count(/[a-z]/gi) ? "bn" : "en";
};
/** Only addresses that open a page or an email: a PDF can hold others that run something. */
const safe = (url?: string) => (url && /^(https?:|mailto:|tel:)/i.test(url) ? url : undefined);

// ---- Markdown ----

/** Signs that would change how the text looks. */
const escaped = (text: string) => text.replace(/[\\`*[\]<]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\$&");

function markRuns(runs: Run[]) {
  let text = "";
  for (const [i, { text: words, bold, italic, url }] of runs.entries()) {
    const [, before, inner, after] = /^(\s*)([^]*?)(\s*)$/.exec(words)!;
    if (!inner) {
      text += words;
      continue;
    }
    const sign = `${bold ? "**" : ""}${italic ? "*" : ""}`;
    // A sign that touches a letter outside isn't read as one, so it's left out there.
    const loose = !/[\p{L}\p{N}]$/u.test(before || text) && !/^[\p{L}\p{N}]/u.test(after || (runs[i + 1]?.text ?? ""));
    const marked = sign && loose ? `${sign}${escaped(inner)}${[...sign].reverse().join("")}` : escaped(inner);
    const link = safe(url);
    text += before + (link ? `[${marked}](${link.replace(/[()\s<>]/g, (sign) => `%${sign.charCodeAt(0).toString(16).padStart(2, "0")}`)})` : marked) + after;
  }
  return text;
}
/** The start of a line can look like a heading, a list or a rule. */
const lineStart = (text: string) => text.replace(/^(\s*)([#>+-]|\d+[.)])(?=\s|$)/gm, (_, space, sign) => `${space}${/\d/.test(sign) ? `${sign.slice(0, -1)}\\${sign.at(-1)}` : `\\${sign}`}`);

function markBlock(block: Block, next?: Block): string {
  if (block.kind === "heading") return `${"#".repeat(block.level)} ${markRuns(block.runs).replace(/\s+/g, " ")}\n\n`;
  if (block.kind === "paragraph") return `${lineStart(markRuns(block.runs)).trim().replace(/\n/g, "  \n")}\n\n`;
  if (block.kind === "picture") return `![](${block.name})\n\n`;
  if (block.kind === "item") {
    const number = /^\(?(\d+)[.)\]]$/.exec(block.marker)?.[1];
    const plain = /^[^\p{L}\p{N}]$/u.test(block.marker);
    return `${"    ".repeat(block.level)}${number ? `${number}.` : "-"} ${number || plain ? "" : `${escaped(block.marker)} `}${markRuns(block.runs)}\n${next?.kind === "item" ? "" : "\n"}`;
  }
  const [head, ...rows] = rowsIn(block).map((row) => row.map((text) => escaped(text).replace(/\|/g, "\\|").replace(/\s*\n\s*/g, "<br>")));
  return `${[head, head.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n")}\n\n`;
}

export const toMarkdown = ({ sheets }: Structure) => {
  const blocks = sheets.flatMap(({ blocks }) => blocks);
  return `${blocks.map((block, i) => markBlock(block, blocks[i + 1])).join("").trim()}\n`;
};

// ---- Web page and e-book ----

const html = (text: string) => text.replace(/[&<>"]/g, (letter) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[letter]!).replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "");
const htmlRuns = (runs: Run[]) =>
  runs.map(({ text, bold, italic, url }) => {
    let words = html(text).replace(/\n/g, "<br/>");
    if (italic && text.trim()) words = `<em>${words}</em>`;
    if (bold && text.trim()) words = `<strong>${words}</strong>`;
    return safe(url) ? `<a href="${html(url!)}">${words}</a>` : words;
  }).join("");

function htmlTable({ rows, cells, head }: Grid) {
  const lines = Array.from({ length: rows }, (_, row) => {
    const tag = head && row === 0 ? "th" : "td";
    return `<tr>${cells.filter((cell) => cell.row === row).sort((a, b) => a.column - b.column).map(({ rows, columns, text }) => `<${tag}${rows > 1 ? ` rowspan="${rows}"` : ""}${columns > 1 ? ` colspan="${columns}"` : ""}>${html(text).replace(/\n/g, "<br/>")}</${tag}>`).join("")}</tr>`;
  });
  return `<table>${head ? `<thead>${lines.shift()}</thead>` : ""}<tbody>${lines.join("")}</tbody></table>`;
}

/** `srcOf` says where a picture is. The result is also valid as XHTML, which e-books need. */
function htmlBlocks(blocks: Block[], srcOf: (picture: Extract<Block, { kind: "picture" }>) => string, idOf?: (block: Block) => string) {
  let text = "";
  let depth = -1; // of the list that's open
  const close = (to: number) => {
    for (; depth > to; depth--) text += "</li></ul>";
  };
  for (const block of blocks) {
    if (block.kind === "item") {
      const to = Math.min(block.level, depth + 1);
      if (to > depth) text += "<ul>";
      else (close(to), (text += "</li>"));
      depth = to;
      text += `<li>${/^[\p{L}\p{N}([]/u.test(block.marker) ? `<span class="marker">${html(block.marker)}</span> ` : `<span class="marker">•</span> `}${htmlRuns(block.runs)}`;
      continue;
    }
    close(-1);
    if (block.kind === "heading") text += `<h${block.level}${idOf ? ` id="${idOf(block)}"` : ""}>${htmlRuns(block.runs)}</h${block.level}>`;
    else if (block.kind === "paragraph") text += `<p>${htmlRuns(block.runs)}</p>`;
    else if (block.kind === "table") text += htmlTable(block);
    else text += `<p><img src="${srcOf(block)}" alt=""/></p>`;
    text += "\n";
  }
  close(-1);
  return text;
}

const LOOK = `body{margin:0 auto;max-width:44rem;padding:1.5rem;font:1rem/1.6 system-ui,"Noto Sans Bengali","Hind Siliguri",sans-serif;color:#1c1b22;background:#fff}
h1,h2,h3,h4,h5{line-height:1.25;margin:1.6em 0 .5em}p{margin:0 0 1em}img{max-width:100%;height:auto}a{color:#3f37c9}
ul{list-style:none;margin:0 0 1em;padding-left:1.4em}li{margin:.25em 0;text-indent:-1.1em;padding-left:1.1em}li ul{text-indent:0;margin:.25em 0}
table{border-collapse:collapse;margin:0 0 1.2em;display:block;overflow-x:auto}th,td{border:1px solid #c9c7d4;padding:.35em .6em;text-align:left;vertical-align:top}th{background:#f3f2f8}`;

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
type Picture = Extract<Block, { kind: "picture" }>;
export const picturesOf = ({ sheets }: Pick<Structure, "sheets">) => sheets.flatMap(({ blocks }) => blocks.filter((block): block is Picture => block.kind === "picture"));

/** One web page with everything in it. */
export async function toHtml(made: Structure) {
  const { title, author } = made;
  const sources = new Map<Picture, string>();
  for (const picture of picturesOf(made)) sources.set(picture, await dataUrl(picture.blob));
  const body = htmlBlocks(made.sheets.flatMap(({ blocks }) => blocks), (picture) => sources.get(picture)!);
  return `<!DOCTYPE html>
<html lang="${languageOf(made.sheets)}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${html(title)}</title>
${author ? `<meta name="author" content="${html(author)}"/>\n` : ""}<style>${LOOK}</style>
</head>
<body>
${body}</body>
</html>
`;
}

/** An e-book (EPUB 3) with a chapter for each main heading. */
export async function toEpub(made: Structure) {
  const { title, author } = made;
  const language = languageOf(made.sheets);
  const blocks = made.sheets.flatMap(({ blocks }) => blocks);
  const headings = blocks.filter((block) => block.kind === "heading");
  // The largest headings that are used more than once start a chapter. A title on its own doesn't.
  const level = [1, 2, 3].find((level) => headings.filter((heading) => heading.level === level).length > 1) ?? 1;
  const chapters: Block[][] = [[]];
  for (const block of blocks) {
    if (block.kind === "heading" && block.level <= level && chapters.at(-1)!.some(({ kind }) => kind !== "heading")) chapters.push([]);
    chapters.at(-1)!.push(block);
  }
  const ids = new Map(headings.map((heading, i) => [heading as Block, `h${i + 1}`]));
  const page = (title: string, body: string) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${language}" xml:lang="${language}">
<head><title>${html(title)}</title><link rel="stylesheet" type="text/css" href="look.css"/></head>
<body>
${body}</body>
</html>
`;
  const entries: [title: string, address: string][] = [];
  const files: Record<string, Uint8Array> = {};
  chapters.forEach((blocks, i) => {
    const name = `part-${i + 1}.xhtml`;
    const own = blocks.filter((block) => block.kind === "heading" && block.level <= level);
    for (const heading of own) if ("runs" in heading) entries.push([wordsOf(heading.runs).trim(), `${name}#${ids.get(heading)}`]);
    if (!own.length) entries.push([i ? `Part ${i + 1}` : title, name]);
    files[name] = strToU8(page(entries.at(-1)![0], htmlBlocks(blocks, ({ name }) => name, (block) => ids.get(block)!)));
  });
  const pictures = picturesOf(made);
  for (const { name, blob } of pictures) files[name] = new Uint8Array(await blob.arrayBuffer());
  files["look.css"] = strToU8(LOOK.replace(/^body\{[^}]*\}/, "body{line-height:1.6}"));
  files["nav.xhtml"] = strToU8(page("Contents", `<nav epub:type="toc"><h1>Contents</h1><ol>${entries.map(([title, address]) => `<li><a href="${address}">${html(title)}</a></li>`).join("")}</ol></nav>\n`));
  files["book.opf"] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${language}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:${crypto.randomUUID()}</dc:identifier><dc:title>${html(title)}</dc:title><dc:language>${language}</dc:language>${author ? `<dc:creator>${html(author)}</dc:creator>` : ""}<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, "Z")}</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="look" href="look.css" media-type="text/css"/>${chapters.map((_, i) => `<item id="p${i + 1}" href="part-${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join("")}${pictures.map(({ name, blob }, i) => `<item id="i${i + 1}" href="${name}" media-type="${blob.type}"/>`).join("")}</manifest>
<spine>${chapters.map((_, i) => `<itemref idref="p${i + 1}"/>`).join("")}</spine>
</package>
`);
  const container = `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;
  // Readers look for the first entry at a fixed place, so it comes first and isn't compressed.
  const packed = zipSync({ mimetype: [strToU8("application/epub+zip"), { level: 0 }], "META-INF/container.xml": strToU8(container), ...Object.fromEntries(Object.entries(files).map(([name, data]) => [`book/${name}`, data])) });
  return new Blob([packed as Uint8Array<ArrayBuffer>], { type: "application/epub+zip" });
}

// ---- JSON ----

const point = (value: number) => Math.round(value * 10) / 10;

/** Everything that was read, with its place on the page in points from the top left corner. */
export const toJson = ({ sheets, title, author, pageCount }: Structure) =>
  `${JSON.stringify(
    {
      title, author, pageCount,
      pages: sheets.map(({ page, width, height, blocks }) => ({
        page, width: point(width), height: point(height),
        blocks: blocks.map((block) => {
          const { x, y, w, h } = block.box;
          const box = { x: point(x), y: point(y), width: point(w), height: point(h) };
          if (block.kind === "table") return { type: "table", rows: rowsIn(block), box };
          if (block.kind === "picture") return { type: "picture", box };
          const links = [...new Set(block.runs.flatMap(({ url }) => (url ? [url] : [])))];
          return { type: block.kind === "item" ? "listItem" : block.kind, ...(block.kind === "item" ? { marker: block.marker, level: block.level + 1 } : block.kind === "heading" ? { level: block.level } : {}), text: wordsOf(block.runs), ...(links.length ? { links } : {}), box };
        }),
      })),
    },
    null,
    2,
  )}\n`;

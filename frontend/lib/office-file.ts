import { strFromU8, unzipSync, type Unzipped } from "fflate";
import { familyOf } from "./page-reader";
import { PdfError } from "./pdf/error";
import { loadStyle } from "./type";
import { attrs, kids } from "./word-xml";

// Opens Word, Excel and PowerPoint files: each is a ZIP of XML files that point to each other.
export type Links = Map<string, { target: string; outside: boolean; kind?: string }>;
export type App = "Word" | "Excel" | "PowerPoint";

const MOST = 500 * 1024 ** 2; // bytes, unpacked
export const damaged = (app: App) => new PdfError(`This file is damaged, or isn't really ${app === "Excel" ? "an" : "a"} ${app} file.`);

/** `all`: also parts that aren't needed to show the file. */
export function unpack(bytes: Uint8Array, app: App, all = false): Unzipped {
  let size = 0;
  try {
    const parts = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (!(all || /\.(xml|rels)$|\/media\//i.test(name)) || size > MOST) return false;
        size += originalSize;
        return size <= MOST;
      },
    });
    if (size <= MOST) return parts;
  } catch {
    throw damaged(app);
  }
  throw new PdfError(`This file is too large when it's unpacked. Make its pictures smaller in ${app}, then try again.`);
}

export function readXml(bytes: Uint8Array | undefined) {
  const root = bytes && new DOMParser().parseFromString(new TextDecoder(bytes[0] === 0xff ? "utf-16le" : bytes[0] === 0xfe ? "utf-16be" : "utf-8").decode(bytes), "text/xml").documentElement;
  return root && !root.getElementsByTagName("parsererror").length ? root : undefined;
}

/** Checks a file without reading all of it. */
export async function checkOffice(file: File, app: App) {
  const start = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (start[0] === 0x50 && start[1] === 0x4b) return;
  if (start[0] !== 0xd0 || start[1] !== 0xcf) throw damaged(app);
  const locked = strFromU8(new Uint8Array(await file.arrayBuffer()), true).includes("E\0n\0c\0r\0y\0p\0t\0e\0d\0P\0a\0c\0k\0a\0g\0e");
  if (locked) throw new PdfError(`This file is locked with a password. Open it in ${app}, remove the password, save it, and use the new file.`);
  throw new PdfError(
    {
      Word: "This is the old Word format (DOC). Open the file in Word, choose “Save as” and “Word Document (.docx)”, and use the new file.",
      Excel: "This is the old Excel format (XLS). Open the file in Excel, choose “Save as” and “Excel Workbook (.xlsx)”, and use the new file.",
      PowerPoint: "This is the old PowerPoint format (PPT). Open the file in PowerPoint, choose “Save as” and “PowerPoint Presentation (.pptx)”, and use the new file.",
    }[app],
  );
}

export type Office = Awaited<ReturnType<typeof openOffice>>;
export async function openOffice(file: File, app: App) {
  await checkOffice(file, app);
  const parts = unpack(new Uint8Array(await file.arrayBuffer()), app);
  const xml = (path: string | undefined) => (path === undefined ? undefined : readXml(parts[path] ?? parts[Object.keys(parts).find((name) => name.toLowerCase() === path.toLowerCase()) ?? ""]));
  const linksOf = (path: string): Links => {
    const [, folder, name] = /^(.*\/)?([^/]*)$/.exec(path)!;
    return new Map(kids(xml(`${folder ?? ""}_rels/${name}.rels`), "Relationship").map((one) => {
      const { Id, Target = "", TargetMode, Type = "" } = attrs(one);
      const target = TargetMode === "External" ? Target : new URL(Target, `file:///${folder ?? ""}`).pathname.slice(1);
      return [Id, { target, outside: TargetMode === "External", kind: Type.split("/").pop() }];
    }));
  };
  const partOf = (links: Links, kind: string) => [...links.values()].find((link) => link.kind === kind)?.target;
  const main = partOf(linksOf(""), "officeDocument") ?? { Word: "word/document.xml", Excel: "xl/workbook.xml", PowerPoint: "ppt/presentation.xml" }[app];

  // Charts are laid out here, so their fonts have to be there first.
  const charts = Object.keys(parts).filter((name) => /\/charts\/chart[^/]*\.xml$/i.test(name));
  if (charts.length) {
    const text = [...charts, ...Object.keys(parts).filter((name) => /\/theme\/[^/]*\.xml$/i.test(name))].map((name) => new TextDecoder().decode(parts[name])).join("");
    const bangla = /[\u0980-\u09ff]/.test(text);
    const families = new Set([...new Set([...text.matchAll(/latin typeface="([^"+]+)"/g)].map(([, name]) => name)), "Calibri", ...(bangla ? ["serif"] : [])].map(familyOf));
    await Promise.all([...families].flatMap((family) => [false, true].flatMap((bold) => [false, true].map((italic) => loadStyle({ family, bold, italic }, bangla ? "aক" : "a")))));
  }

  const pictures = new Map<string, string | undefined>();
  /** The address of a picture. Missing for kinds that browsers can't show, such as EMF drawings. */
  function pictureAt(links: Links, id: string | undefined) {
    const link = links.get(id ?? "");
    if (!link || link.outside) return undefined;
    if (!pictures.has(link.target)) {
      const bytes = parts[link.target];
      const kind = { png: "png", jpg: "jpeg", jpeg: "jpeg", jpe: "jpeg", gif: "gif", bmp: "bmp", webp: "webp", svg: "svg+xml" }[link.target.split(".").pop()!.toLowerCase()];
      let letters = "";
      if (bytes && kind) for (let at = 0; at < bytes.length; at += 0x8000) letters += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      pictures.set(link.target, letters ? `data:image/${kind};base64,${btoa(letters)}` : undefined);
    }
    return pictures.get(link.target);
  }
  const title = [...(xml("docProps/core.xml")?.children ?? [])].find(({ localName }) => localName === "title")?.textContent?.trim() ?? "";
  return { xml, linksOf, partOf, main, links: linksOf(main), pictureAt, title };
}

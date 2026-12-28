import { strToU8, zipSync } from "fflate";

export const OFFICE = "application/vnd.openxmlformats-officedocument";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** The smallest real Office file: one main part, and whatever it points to. */
export function pack(name: string, main: string, type: string, parts: Record<string, string>, others = "") {
  const files = {
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/${main}" ContentType="${OFFICE}.${type}.main+xml"/>${others}</Types>`,
    "_rels/.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${RELATIONS}/officeDocument" Target="${main}"/></Relationships>`,
    ...parts,
  };
  const buffer = Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(HEAD + text)]))));
  return { name, mimeType: "application/octet-stream", buffer };
}

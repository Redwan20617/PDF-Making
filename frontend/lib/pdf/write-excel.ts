import { strToU8, zipSync } from "fflate";
import type { FoundTable } from "./structure";

const MONEY = "(?:[$€£¥₹৳₩₽]|US\\$|Tk\\.?|BDT|USD|EUR|Rs\\.?|INR)";
const AMOUNT = new RegExp(`^(\\()?\\s*(${MONEY})?\\s*([-−–])?\\s*(${MONEY})?\\s*(\\d+(?:,\\d{2,3})*(?:\\.\\d+)?|\\.\\d+|\\d{1,3}(?:\\.\\d{3})+,\\d+)\\s*(%)?\\s*(${MONEY})?\\s*(\\))?$`, "i");

/** The number a cell holds, and how Excel has to show it to look the same. Nothing for text, and for phone and account numbers. */
export function numberIn(text: string): { value: number; shown: string } | undefined {
  const plain = text.trim();
  const found = AMOUNT.exec(plain.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x9e6)));
  if (!found) return;
  const [, open, before, minus, money, number, percent, after, close] = found;
  if (!open !== !close || [before, money, after].filter(Boolean).length > 1) return;
  const [whole, rest = ""] = (/\..*,/.test(number) ? number.replace(/[.,]/g, (sign) => (sign === "." ? "," : ".")) : number).split("."); // 1.234,50
  const groups = whole.split(",");
  if (groups.length > 1 && !(groups.at(-1)!.length === 3 && groups[0].length < 4 && groups.slice(1, -1).every(({ length }) => length === groups[1].length))) return;
  const bare = groups.join("");
  if ((bare.length > 1 && bare[0] === "0") || bare.length + rest.length > 15) return;
  const lakh = groups.length > 2 && groups[1].length === 2; // 12,34,567
  const ends = rest && `.${"0".repeat(rest.length)}`;
  const sign = before ?? money;
  const [start, end] = [sign ? `"${sign}${/[a-z.]$/i.test(sign) ? " " : ""}"` : "", `${percent ? "%" : ""}${after ? `" ${after}"` : ""}`];
  let shown = `${start}${groups.length > 1 ? "#,##0" : "0"}${ends}${end}`;
  if (lakh) shown = `[>=10000000]${start}##\\,##\\,##\\,##0${ends}${end};[>=100000]${start}##\\,##\\,##0${ends}${end};${start}##,##0${ends}${end}`;
  else if (open) shown = `${shown}_);(${shown})`;
  if (/[০-৯]/.test(plain)) shown = shown.split(";").map((part) => part.replace(/^(\[>=\d+\])?/, "$1[$-5000445]")).join(";"); // shown in Bangla digits
  const value = Number(`${bare || 0}${rest && `.${rest}`}`) / (percent ? 100 : 1);
  return { value: Number(value.toPrecision(15)) * (minus || open ? -1 : 1), shown };
}

const xml = (text: string) => text.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`).replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "");
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const [MAIN, OFFICE, PACKAGE] = ["http://schemas.openxmlformats.org/spreadsheetml/2006/main", "http://schemas.openxmlformats.org/officeDocument/2006/relationships", "http://schemas.openxmlformats.org/package/2006"];

/** "A" for 0, "AB" for 27. */
const letterOf = (column: number): string => (column > 25 ? letterOf(Math.floor(column / 26) - 1) : "") + String.fromCharCode(65 + (column % 26));

/** An Excel workbook with a sheet for each table, and numbers as numbers. */
export function toExcel(tables: FoundTable[]) {
  const formats: string[] = [];
  // The first one is for all cells outside the table.
  const styles = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>', '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>', '<xf numFmtId="0" fontId="1" fillId="0" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'];
  const names = new Map<number, number>();
  const sheets = tables.map(({ rows, columns, cells, head, page }) => {
    const wide = Array<number>(columns).fill(6);
    const lines = Array.from({ length: rows }, () => Array<string>(columns).fill(""));
    const merged: string[] = [];
    for (const { row, column, rows, columns, text } of cells) {
      const place = `${letterOf(column)}${row + 1}`;
      const top = head && row === 0;
      const number = top ? undefined : numberIn(text);
      if (columns === 1) wide[column] = Math.max(wide[column], ...text.split("\n").map((line) => Math.min(60, line.length + 2)));
      if (number) {
        if (!formats.includes(number.shown)) {
          formats.push(number.shown);
          styles.push(`<xf numFmtId="${163 + formats.length}" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>`);
        }
        lines[row][column] = `<c r="${place}" s="${formats.indexOf(number.shown) + 3}"><v>${number.value}</v></c>`;
      } else lines[row][column] = `<c r="${place}" s="${top ? 2 : 1}" t="inlineStr"><is><t xml:space="preserve">${xml(text.slice(0, 32_767))}</t></is></c>`; // a text that starts with "=" stays a text this way
      if (rows > 1 || columns > 1) merged.push(`<mergeCell ref="${place}:${letterOf(column + columns - 1)}${row + rows}"/>`);
    }
    const again = (names.get(page) ?? 0) + 1;
    names.set(page, again);
    return {
      name: `Page ${page}${again > 1 ? ` (${again})` : ""}`,
      data: `${HEAD}<worksheet xmlns="${MAIN}"><cols>${wide.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join("")}</cols><sheetData>${lines.map((line, i) => `<row r="${i + 1}">${line.join("")}</row>`).join("")}</sheetData>${merged.length ? `<mergeCells count="${merged.length}">${merged.join("")}</mergeCells>` : ""}</worksheet>`,
    };
  });
  const files = {
    "[Content_Types].xml": `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${sheets.map(({ name }, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${HEAD}<styleSheet xmlns="${MAIN}">${formats.length ? `<numFmts count="${formats.length}">${formats.map((shown, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xml(shown)}"/>`).join("")}</numFmts>` : ""}<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="2"><border><left/><right/><top/><bottom/></border><border>${["left", "right", "top", "bottom"].map((side) => `<${side} style="thin"><color rgb="FFBFBFBF"/></${side}>`).join("")}</border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${styles.length}">${styles.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    ...Object.fromEntries(sheets.map(({ data }, i) => [`xl/worksheets/sheet${i + 1}.xml`, data])),
  };
  const packed = zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));
  return new Blob([packed as Uint8Array<ArrayBuffer>], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

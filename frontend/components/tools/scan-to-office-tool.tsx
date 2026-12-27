"use client";
import { useState } from "react";
import { plural } from "@/lib/format";
import type { FromScanTool, MadeFromScan } from "@/lib/office";
import { formatRanges } from "@/lib/pages";
import { ExcelOptions } from "./pdf-to-office-tool";
import { ScanForm, type Scans } from "./scan-form";

export function ScanToOfficeTool({ tool }: { tool: FromScanTool }) {
  const excel = tool === "scanned-pdf-to-excel";
  const [options, setOptions] = useState<{ text: boolean; sheets: "one" | "pages" }>({ text: false, sheets: "one" });
  const name = excel ? "Excel" : "Word";
  return (
    <ScanForm
      fetches={21}
      title={`Your ${name} file is ready`}
      action={`Convert to ${name}`}
      options={() => excel && <ExcelOptions options={options} onChange={setOptions} />}
      work={async ({ file, name, language, pages, unit }, work) => {
        const { blob, ...made } = await (await import("@/lib/pdf/to-office")).toOffice<MadeFromScan>(tool, file, { ...options, language, pages }, work);
        const from = plural(made.pages, unit);
        return {
          outputs: [{ name: `${name}.${excel ? "xlsx" : "docx"}`, blob, detail: made.tables === undefined ? from : `${plural(made.tables, "table")} from ${from}` }],
          note: <Notes made={made} unit={unit} />,
        };
      }}
    />
  );
}

/** What the visitor should check, and what couldn't be read. */
function Notes({ made: { pictures, unsure, tables }, unit }: { made: MadeFromScan; unit: Scans["unit"] }) {
  const list = (pages: number[]) => `${unit === "page" ? "Page" : "Picture"}${pages.length === 1 ? "" : "s"} ${formatRanges(pages.map((page) => page - 1))}`;
  const texts = [
    unsure.length > 0 && `${list(unsure)} ${unsure.length === 1 ? "was" : "were"} hard to read, so expect more mistakes there.`,
    pictures.length > 0 && `${list(pictures)}: no words could be read. ${pictures.length === 1 ? "It" : "They"} may be blank, blurry or handwritten${tables === undefined ? `, so ${pictures.length === 1 ? "it's a picture" : "they're pictures"} in the new file` : ""}.`,
  ].filter(Boolean);
  return (
    <div className="grid gap-2 text-left">
      {texts.length > 0 && <p>{texts.join(" ")}</p>}
      <p>Some letters are always read wrong. Check names, numbers and dates against the scan.</p>
    </div>
  );
}

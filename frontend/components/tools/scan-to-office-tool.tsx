"use client";
import { useState } from "react";
import { plural } from "@/lib/format";
import { scanToOffice, type FromScanTool, type MadeFromScan } from "@/lib/office";
import { formatRanges } from "@/lib/pages";
import { Comparison } from "./comparison";
import { ExcelOptions } from "./pdf-to-office-tool";
import { ScanForm, type Scans } from "./scan-form";

type Made = MadeFromScan & Pick<Scans, "file" | "chosen" | "unit"> & { drawing?: Blob };

export function ScanToOfficeTool({ tool }: { tool: FromScanTool }) {
  const excel = tool === "scanned-pdf-to-excel";
  const [options, setOptions] = useState<{ text: boolean; sheets: "one" | "pages" }>({ text: false, sheets: "one" });
  const [made, setMade] = useState<Made>();
  const name = excel ? "Excel" : "Word";
  return (
    <ScanForm
      kind="server"
      title={`Your ${name} file is ready`}
      action={`Convert to ${name}`}
      options={() => excel && <ExcelOptions options={options} onChange={setOptions} />}
      work={async ({ file, name, language, chosen, pages, unit }, work) => {
        setMade(undefined);
        const { blob, ...result } = await scanToOffice(tool, file, { ...options, language, pages }, work);
        const made = { ...result, file, chosen, unit };
        setMade(made);
        const from = plural(made.pages, unit);
        return {
          outputs: [{ name: `${name}.${excel ? "xlsx" : "docx"}`, blob, detail: made.tables === undefined ? from : `${plural(made.tables, "table")} from ${from}` }],
          note: <Notes made={made} />,
        };
      }}
    >
      {made?.drawing &&
        (excel ? (
          <Comparison title="How the sheet looks when printed" after={made.drawing} pages={made.preview} alt="the Excel file" />
        ) : (
          <Comparison title="Compare it with your scan" before={made.file} after={made.drawing} pages={Math.min(made.preview, made.chosen.length)} match={(page) => made.chosen[page]} name={name} alt="the Word file" />
        ))}
    </ScanForm>
  );
}

/** What the visitor should check, and what couldn't be read. */
function Notes({ made: { unit, pages, pictures, unsure, tables, preview } }: { made: Made }) {
  const list = (pages: number[]) => `${unit === "page" ? "Page" : "Picture"}${pages.length === 1 ? "" : "s"} ${formatRanges(pages.map((page) => page - 1))}`;
  const texts = [
    unsure.length > 0 && `${list(unsure)} ${unsure.length === 1 ? "was" : "were"} hard to read, so expect more mistakes there.`,
    pictures.length > 0 && `${list(pictures)}: no words could be read. ${pictures.length === 1 ? "It" : "They"} may be blank, blurry or handwritten${tables === undefined ? `, so ${pictures.length === 1 ? "it's a picture" : "they're pictures"} in the new file` : ""}.`,
    !preview && "The new file is too large for us to draw, so there's no preview. Open it and look through the pages.",
    tables === undefined && preview > pages && `Some lines take more room in Word, so the file has ${plural(preview - pages, "more page")} than your scan.`,
  ].filter(Boolean);
  return (
    <div className="grid gap-2 text-left">
      {texts.length > 0 && <p>{texts.join(" ")}</p>}
      <p>Some letters are always read wrong. Check names, numbers and dates against the scan.</p>
    </div>
  );
}

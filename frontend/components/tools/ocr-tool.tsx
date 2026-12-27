"use client";
import { Download } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { plural } from "@/lib/format";
import { formatRanges } from "@/lib/pages";
import type { Reading } from "@/lib/pdf/read-scan";
import { Comparison } from "./comparison";
import { CopyText, wholeText } from "./read-text";
import { ScanForm } from "./scan-form";

type Made = Reading & { pdf: Blob; pages: number; name: string };

/** `textOnly`: the visitor wants the words, not a new PDF. */
export function OcrTool({ textOnly }: { textOnly?: boolean }) {
  const [again, setAgain] = useState(false);
  const [made, setMade] = useState<Made>();
  return (
    <ScanForm
      kind={textOnly ? "pictures" : "scans"}
      title={textOnly ? "Your text is ready" : "Your searchable PDF is ready"}
      action="Read text"
      options={(hasPdf) =>
        hasPdf && (
      <Select
        label="Scans that already have text"
        hint={again ? "Replaces the text that a scanner stored." : "Choose to read them again if searching or copying gives wrong words."}
        value={String(again)}
        onChange={(event) => setAgain(event.target.value === "true")}
      >
        <option value="false">Leave them as they are</option>
        <option value="true">Read them again</option>
      </Select>
        )
      }
      work={async ({ file, name, language, chosen, count, unit }, options) => {
        setMade(undefined);
        const { readScan } = await import("@/lib/pdf/read-scan");
        const { blob, ...result } = await readScan(file, chosen, { language, again }, options);
        const made = { ...result, pdf: blob, pages: count, name };
        setMade(made);
        const detail = `${plural(made.read.length, unit)} read`;
        return {
          outputs: [textOnly ? { name: `${name}.txt`, blob: new Blob([wholeText(made)], { type: "text/plain" }), detail } : { name: `${name}-searchable.pdf`, blob, detail }],
          note: <Notes made={made} />,
        };
      }}
    >
      {made && (
        <>
          <Comparison title="Check what was read" after={made.pdf} pages={made.pages} start={made.read[0] - 1} beside={(page) => <PageText made={made} page={page + 1} />} />
          <div className="flex flex-wrap justify-end gap-2">
            <CopyText made={made} />
            {!textOnly && (
              <Button variant="secondary" onClick={() => save(`${made.name}.txt`, wholeText(made))}>
                <Download className="size-4" aria-hidden />
                Download as text
              </Button>
            )}
          </div>
        </>
      )}
    </ScanForm>
  );
}

function save(name: string, text: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function PageText({ made: { read, texts, kept, empty }, page }: { made: Made; page: number }) {
  const place = read.indexOf(page);
  if (place >= 0) return texts[place];
  return <span className="text-muted">{kept.includes(page) ? "This page already had text, so it wasn't read." : empty.includes(page) ? "No words could be read on this page." : "This page wasn't chosen."}</span>;
}

/** What the visitor should check, and why some pages were left out. */
function Notes({ made: { kept, empty, unsure, wrong } }: { made: Made }) {
  const list = (pages: number[]) => `${pages.length === 1 ? "Page" : "Pages"} ${formatRanges(pages.map((page) => page - 1))}`;
  const texts = [
    unsure.length > 0 && `${list(unsure)} ${unsure.length === 1 ? "was" : "were"} hard to read, so expect more mistakes there.`,
    empty.length > 0 && `${list(empty)}: no words could be read. ${empty.length === 1 ? "It" : "They"} may be blank, blurry or handwritten.`,
    kept.length > 0 && `${list(kept)} already had text, so we left ${kept.length === 1 ? "it as it was" : "them as they were"}.`,
    wrong.length > 0 && `${list(wrong)} ${wrong.length === 1 ? "stores" : "store"} other letters than ${wrong.length === 1 ? "it shows" : "they show"}, as old Bangla fonts do. You can search now, but copy the words from here: copying them from the PDF can still give the old letters.`,
  ].filter(Boolean);
  return (
    <div className="grid gap-2 text-left">
      {texts.length > 0 && <p>{texts.join(" ")}</p>}
      <p>Some letters are always read wrong. Check names, numbers and dates against the page.</p>
    </div>
  );
}

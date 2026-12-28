"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { digits } from "@/lib/bangla";
import { baseName, plural } from "@/lib/format";
import { formatRanges } from "@/lib/pages";
import type { StampOptions } from "@/lib/pdf/page-text";
import type { Place } from "@/lib/pdf/stamp";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { PagesField, usePageChoice } from "./page-grid";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";
import { StampPreview } from "./stamp-preview";
import { PLACES } from "./watermark-tool";

export const StampTool = () => <SinglePdf>{(pdf) => <Stamp pdf={pdf} />}</SinglePdf>;

const [GREEN, RED, BLUE] = ["#067647", "#b42318", "#2447d8"];
const STAMPS: Record<string, Record<string, string>> = {
  English: { APPROVED: GREEN, PAID: GREEN, RECEIVED: BLUE, DRAFT: BLUE, COPY: BLUE, FINAL: BLUE, CONFIDENTIAL: RED, REJECTED: RED },
  বাংলা: { অনুমোদিত: GREEN, পরিশোধিত: GREEN, গৃহীত: BLUE, খসড়া: BLUE, অনুলিপি: BLUE, চূড়ান্ত: BLUE, গোপনীয়: RED, বাতিল: RED },
};

function Stamp({ pdf }: { pdf: OnePdf }) {
  const { file, info } = pdf;
  const runner = useJob();
  const choice = usePageChoice(info.pages, digits(1));
  const [ready, setReady] = useState("APPROVED"); // empty for the visitor's own words
  const [own, setOwn] = useState("");
  const [below, setBelow] = useState("");
  const [color, setColor] = useState(GREEN);
  const [place, setPlace] = useState<StampOptions["place"]>("top-right");
  const [size, setSize] = useState(24);
  const [angle, setAngle] = useState(12);

  const text = ready || own.trim();
  const options = { text, below: below.trim(), color, place, size, angle };
  const add = async (target: File, pages: number[], work?: Parameters<Parameters<typeof runner.run>[0]>[0]) => (await import("@/lib/pdf/page-text")).addStamp(target, { pages, ...options }, work);
  const save = () =>
    runner.run(async (work) => {
      const { blob, pages } = await add(file, choice.pages, work);
      return { outputs: [{ name: `${baseName(file.name)}-stamped.pdf`, blob, detail: plural(pages, "page") }] };
    });

  const view = <JobView runner={runner} title="Your stamped PDF is ready" backLabel="Change the stamp" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  return (
    <Panel>
      <FileBar pdf={pdf} />
      <div className="grid gap-6 md:grid-cols-[1fr_18rem]">
        <div className="grid content-start gap-4 sm:grid-cols-2">
          <Select
            label="Stamp"
            value={ready}
            onChange={({ target: { value } }) => {
              setReady(value);
              const usual = Object.values(STAMPS).find((group) => value in group)?.[value];
              if (usual) setColor(usual);
            }}
          >
            {Object.entries(STAMPS).map(([language, group]) => (
              <optgroup key={language} label={language}>
                {Object.keys(group).map((word) => (
                  <option key={word}>{word}</option>
                ))}
              </optgroup>
            ))}
            <option value="">My own words</option>
          </Select>
          {!ready && <Input label="Your words" hint="Any language, including Bangla." value={own} onChange={(event) => setOwn(event.target.value)} maxLength={40} autoComplete="off" />}
          <Input label="Second line" hint="If you like, for example a name or a date." value={below} onChange={(event) => setBelow(event.target.value)} maxLength={60} autoComplete="off" />
          <Input label="Color" type="color" value={color} onChange={(event) => setColor(event.target.value)} />
          <Select label="Position" value={typeof place === "string" ? place : ""} onChange={(event) => event.target.value && setPlace(event.target.value as Place)}>
            {typeof place !== "string" && <option value="">Where I pointed</option>}
            {Object.entries(PLACES)
              .filter(([value]) => value !== "repeat")
              .map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
          </Select>
          <Select label="Size" value={size} onChange={(event) => setSize(Number(event.target.value))}>
            <option value={14}>Small</option>
            <option value={24}>Medium</option>
            <option value={40}>Large</option>
          </Select>
          <Select label="Direction" value={angle} onChange={(event) => setAngle(Number(event.target.value))}>
            <option value={12}>Slightly turned</option>
            <option value={0}>Straight</option>
            <option value={45}>Diagonal</option>
          </Select>
          <PagesField label="Pages" hint={info.pages > 1 ? `For all pages, type ${formatRanges(Array.from({ length: info.pages }, (_, page) => page))}.` : ""} choice={choice} />
        </div>
        {text && choice.pages.length > 0 ? (
          <StampPreview file={file} page={choice.pages[0]} version={JSON.stringify(options)} stamp={(onePage) => add(onePage, [0])} onPoint={setPlace} />
        ) : (
          <p className="text-sm text-muted">{text ? "Choose at least one page." : "Type your words to see a preview."}</p>
        )}
      </div>
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">The stamp goes on {plural(choice.pages.length, "page")}.</p>
        <Button size="lg" onClick={save} disabled={!text || !choice.pages.length}>
          Add stamp
        </Button>
      </ActionBar>
    </Panel>
  );
}

"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { baseName, plural } from "@/lib/format";
import { formatRanges } from "@/lib/pages";
import { BANGLA } from "@/lib/site";
import type { HeaderOptions, Slots } from "@/lib/pdf/page-text";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { PagesField, usePageChoice } from "./page-grid";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";
import { StampPreview } from "./stamp-preview";

export const HeaderFooterTool = () => <SinglePdf>{(pdf) => <HeaderFooter pdf={pdf} />}</SinglePdf>;

const PLACES = ["Header left", "Header center", "Header right", "Footer left", "Footer center", "Footer right"];
const FILL_INS = { "Page number": "{page}", "Number of pages": "{pages}", "Today's date": "{date}", "File name": "{file}" };

function HeaderFooter({ pdf }: { pdf: OnePdf }) {
  const { file, info } = pdf;
  const runner = useJob();
  const choice = usePageChoice(info.pages, formatRanges(Array.from({ length: info.pages }, (_, page) => page)));
  const [texts, setTexts] = useState(PLACES.map(() => ""));
  const [locale, setLocale] = useState(BANGLA ? "bn-BD" : "en-GB");
  const [size, setSize] = useState(10);
  const [color, setColor] = useState("#333333");
  const [gap, setGap] = useState(28);
  const [last, setLast] = useState(4); // where the buttons put things: the field used last
  const fields = useRef<HTMLDivElement>(null);

  const setText = (at: number, text: string) => setTexts((now) => now.with(at, text));
  function insert(what: string) {
    const field = fields.current!.querySelectorAll("input")[last];
    const [from, to] = [field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length];
    setText(last, field.value.slice(0, from) + what + field.value.slice(to));
    field.focus();
  }

  const options = (): Omit<HeaderOptions, "pages"> => {
    const say = (value: number) => value.toLocaleString(locale, { useGrouping: false });
    const values = { pages: say(info.pages), date: new Date().toLocaleDateString(locale, { dateStyle: "long" }), file: baseName(file.name) };
    return {
      size, color, gap,
      textOn(page) {
        const filled = texts.map((text) => text.trim().replace(/\{(page|pages|date|file)\}/g, (_, key: "page" | keyof typeof values) => (key === "page" ? say(page + 1) : values[key])));
        return { header: filled.slice(0, 3) as Slots, footer: filled.slice(3) as Slots };
      },
    };
  };
  const pages = [...choice.pages].sort((a, b) => a - b);
  const save = () =>
    runner.run(async (work) => {
      const { addHeaderFooter } = await import("@/lib/pdf/page-text");
      const result = await addHeaderFooter(file, { pages, ...options() }, work);
      return { outputs: [{ name: `${baseName(file.name)}-with-header.pdf`, blob: result.blob, detail: plural(result.pages, "page") }] };
    });

  const view = <JobView runner={runner} title="Your PDF is ready" backLabel="Change the text" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const written = texts.some((text) => text.trim());
  const ready = written && pages.length > 0;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <div className="grid gap-6 md:grid-cols-[1fr_18rem]">
        <div className="grid content-start gap-5">
          <div ref={fields} className="grid gap-4 sm:grid-cols-3">
            {PLACES.map((label, at) => (
              <Input key={label} label={label} value={texts[at]} onChange={(event) => setText(at, event.target.value)} onFocus={() => setLast(at)} maxLength={200} autoComplete="off" />
            ))}
          </div>
          <div role="group" aria-label={`Insert in ${PLACES[last]}`} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Insert in {PLACES[last].toLowerCase()}:</span>
            {Object.entries(FILL_INS).map(([name, what]) => (
              <Button key={what} variant="secondary" onClick={() => insert(what)}>
                {name}
              </Button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Numbers and dates" value={locale} onChange={(event) => setLocale(event.target.value)}>
              <option value="en-GB">English (1, 2, 3)</option>
              <option value="bn-BD">বাংলা (১, ২, ৩)</option>
            </Select>
            <Select label="Text size" value={size} onChange={(event) => setSize(Number(event.target.value))}>
              <option value={8}>Small</option>
              <option value={10}>Medium</option>
              <option value={13}>Large</option>
            </Select>
            <Select label="Distance from the edge" value={gap} onChange={(event) => setGap(Number(event.target.value))}>
              <option value={17}>Near (6 mm)</option>
              <option value={28}>Medium (10 mm)</option>
              <option value={43}>Far (15 mm)</option>
            </Select>
            <Input label="Color" type="color" value={color} onChange={(event) => setColor(event.target.value)} />
            <PagesField label="Pages" hint="To skip a cover, start at page 2." choice={choice} />
          </div>
        </div>
        {ready ? (
          <StampPreview
            file={file}
            page={pages[0]}
            version={JSON.stringify([texts, locale, size, color, gap])}
            stamp={async (onePage) => {
              const now = options();
              return (await import("@/lib/pdf/page-text")).addHeaderFooter(onePage, { ...now, pages: [0], textOn: () => now.textOn(pages[0]) });
            }}
          />
        ) : (
          <p className="text-sm text-muted">{written ? "Choose at least one page." : "Type in one of the places to see a preview."}</p>
        )}
      </div>
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">{ready ? `Goes on ${plural(pages.length, "page")}.` : "Nothing to add yet."}</p>
        <Button size="lg" onClick={save} disabled={!ready}>
          Add header and footer
        </Button>
      </ActionBar>
    </Panel>
  );
}

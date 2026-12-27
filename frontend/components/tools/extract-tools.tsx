"use client";
import { Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { baseName, plural } from "@/lib/format";
import { formatRanges } from "@/lib/pages";
import { PdfError } from "@/lib/pdf/error";
import type { FoundLink } from "@/lib/pdf/find-links";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { PageGrid, PagesField, usePageChoice } from "./page-grid";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

export const ExtractImagesTool = () => <SinglePdf>{(pdf) => <Pictures pdf={pdf} />}</SinglePdf>;
export const ExtractLinksTool = () => <SinglePdf>{(pdf) => <Links pdf={pdf} />}</SinglePdf>;

function Pictures({ pdf }: { pdf: OnePdf }) {
  const { file, info, thumbnails } = pdf;
  const runner = useJob();
  const choice = usePageChoice(info.pages, formatRanges(Array(info.pages).keys()));
  const { pages } = choice;

  const extract = () =>
    runner.run(async (work) => {
      const { pictures, small, reduced, damaged } = await (await import("@/lib/pdf/pictures")).extractPictures(file, [...pages].sort((a, b) => a - b), work);
      if (!pictures.length) throw new PdfError(`There are no pictures on ${pages.length === 1 ? "this page" : "these pages"}. Charts and logos are often drawn with lines instead. PDF to PNG saves the whole page as a picture.`);
      const digits = String(info.pages).length;
      const counts = new Map<number, number>();
      const notes = [
        small && `${plural(small, "tiny picture")} ${small === 1 ? "was" : "were"} left out. PDFs draw lines, dots and shadows with these.`,
        reduced && `${plural(reduced, "picture")} ${reduced === 1 ? "is" : "are"} very large, so ${reduced === 1 ? "it was" : "they were"} made smaller.`,
        damaged && `${plural(damaged, "picture")} couldn't be read.`,
      ].filter(Boolean);
      return {
        outputs: pictures.map(({ page, blob, type, width, height }) => {
          const place = (counts.get(page) ?? 0) + 1;
          counts.set(page, place);
          return { blob, name: `${baseName(file.name)}-page-${String(page + 1).padStart(digits, "0")}-${place}.${type}`, detail: `${width} × ${height}` };
        }),
        note: notes.length > 0 && notes.join(" "),
      };
    }, `${baseName(file.name)}-images.zip`);

  const view = <JobView runner={runner} title="Your pictures are ready" backLabel="Change pages" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      {info.pages > 1 && (
        <>
          <PagesField label="Pages" hint="Type page numbers, or select pages below." choice={choice} />
          <PageGrid count={info.pages} thumbnails={thumbnails} onToggle={choice.toggle} look={(page) => ({ tone: choice.has(page) ? "brand" : "plain" })} />
        </>
      )}
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center" aria-live="polite">
          {pages.length ? `Looks for pictures on ${plural(pages.length, "page")}.` : "No pages selected."}
        </p>
        <Button size="lg" onClick={extract} disabled={!pages.length}>
          Get pictures
        </Button>
      </ActionBar>
    </Panel>
  );
}

function Links({ pdf }: { pdf: OnePdf }) {
  const { file, info } = pdf;
  const runner = useJob();
  const [links, setLinks] = useState<FoundLink[]>([]);
  const find = () =>
    runner.run(async (work) => {
      const [{ findLinks }, { toCsv }] = await Promise.all([import("@/lib/pdf/find-links"), import("@/lib/csv")]);
      const found = await findLinks(file, work);
      if (!found.length) throw new PdfError("There are no links in this PDF, and no web or email addresses in its text. If it's a scan, read it with OCR PDF first.");
      setLinks(found);
      const written = found.filter((link) => link.written).length;
      return {
        outputs: [{ name: `${baseName(file.name)}-links.csv`, blob: toCsv([["Page", "Words", "Leads to", "Can be clicked"], ...found.map(({ page, text, to, written }) => [String(page), text, to, written ? "No" : "Yes"])]), detail: plural(found.length, "link") }],
        note: written > 0 && `${written === 1 ? "1 address is" : `${written} addresses are`} only written on the page, so nothing happens when you click ${written === 1 ? "it" : "them"}. Links & Bookmarks can change that.`,
      };
    });
  const copy = () =>
    navigator.clipboard.writeText([...new Set(links.map(({ to }) => to).filter((to) => /[.:]/.test(to)))].join("\n")).then(
      () => toast("Addresses copied.", "success"),
      () => toast("Your browser didn't allow copying. Select the addresses and copy them yourself.", "warning"),
    );

  const view = (
    <JobView runner={runner} title={`${plural(links.length, "link")} found`} backLabel="Back" onStartOver={pdf.close}>
      <section aria-label="Links" className="grid gap-3 border-t border-line pt-5">
        <Button variant="secondary" className="justify-self-end" onClick={copy}>
          <Copy className="size-4" aria-hidden />
          Copy addresses
        </Button>
        <ul className="divide-y divide-line border-y border-line text-sm">
          {links.map(({ page, text, to, written }, i) => (
            <li key={i} className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[4.5rem_1fr_1.4fr]">
              <span className="text-muted">Page {page}</span>
              <span className="min-w-0 break-words">{written ? <span className="text-muted">Only written there</span> : text || <span className="text-muted">On a picture or empty area</span>}</span>
              <Address to={to} />
            </li>
          ))}
        </ul>
      </section>
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">Looks at {info.pages === 1 ? "the page" : `all ${info.pages} pages`}.</p>
        <Button size="lg" onClick={find}>
          Find links
        </Button>
      </ActionBar>
    </Panel>
  );
}

/** The whole address, because the words of a link can hide where it leads. Only web and email addresses open: a PDF can hold others that run something. */
function Address({ to }: { to: string }) {
  const url = /^(https?:|mailto:)/i.test(to) ? to : /^www\./i.test(to) ? `https://${to}` : undefined;
  if (!url) return <span className="min-w-0 break-all">{to}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 break-all text-brand-700 underline underline-offset-2">
      {to}
    </a>
  );
}

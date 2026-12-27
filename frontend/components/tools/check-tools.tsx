"use client";
import { CircleAlert, CircleCheck, Eye, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { baseName, plural } from "@/lib/format";
import { handOff } from "@/lib/handoff";
import { formatRanges, namePages } from "@/lib/pages";
import { BY_HAND, type Finding } from "@/lib/pdf/accessibility";
import type { Direction } from "@/lib/pdf/direction";
import type { FontIn } from "@/lib/pdf/fonts-in";
import { toolBySlug } from "@/lib/tools";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { PageGrid } from "./page-grid";
import { Reading } from "./reading";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

export const FontsTool = () => (
  <SinglePdf locked="read">
    {(pdf) => (
      <Panel>
        <FileBar pdf={pdf} />
        <Reading pdf={pdf} read={async ({ file, password }) => (await import("@/lib/pdf/fonts-in")).fontsIn(file, password)} failed="The fonts of this PDF couldn't be read." show={(fonts) => <Fonts fonts={fonts} pages={pdf.info.pages} />} />
      </Panel>
    )}
  </SinglePdf>
);

const STORED = { all: "In the file", some: "In the file, only the letters it uses", no: "Not in the file" };

function Fonts({ fonts, pages }: { fonts: FontIn[]; pages: number }) {
  if (!fonts.length) return <p className="text-sm">This PDF uses no fonts. If you can see words, they&apos;re pictures or drawings. OCR PDF can turn those into text.</p>;
  const [missing, unclear, old] = [fonts.filter(({ embedded }) => embedded === "no"), fonts.filter(({ readable, old }) => !readable && !old), fonts.filter(({ old }) => old)];
  return (
    <div className="grid gap-4">
      {missing.length > 0 ? (
        <Notice tone="warning">
          {plural(missing.length, "font")} of {fonts.length} {missing.length === 1 ? "isn't" : "aren't"} in the file. A device that doesn&apos;t have {missing.length === 1 ? "it" : "them"} shows a similar font, so the text can look different.
        </Notice>
      ) : (
        <Notice tone="success">{fonts.length === 1 ? "The font is" : `All ${fonts.length} fonts are`} in the file, so the text looks the same on every device.</Notice>
      )}
      {old.length > 0 && <Notice tone="warning">{old.map(({ name }) => name).join(", ")}: an old Bangla font that stores English letters. Copied text comes out wrong. Bangla OCR can give you the right text.</Notice>}
      {unclear.length > 0 && <Notice>{plural(unclear.length, "font")} may not say which letters {unclear.length === 1 ? "its" : "their"} shapes are, so copying or searching that text may not work.</Notice>}
      <ul aria-label="Fonts" className="divide-y divide-line border-y border-line text-sm">
        {fonts.map(({ name, type, embedded, pages: used }, i) => (
          <li key={i} className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[1.4fr_7rem_1.4fr_1fr]">
            <span className="min-w-0 font-medium break-words">{name}</span>
            <span className="text-muted">{type}</span>
            <span className={embedded === "no" ? "text-warning-700" : ""}>{STORED[embedded]}</span>
            <span className="min-w-0 break-words text-muted">{used.length === pages && pages > 1 ? "Every page" : `Page${used.length > 1 ? "s" : ""} ${formatRanges(used)}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const AccessibilityTool = () => (
  <SinglePdf>
    {(pdf) => (
      <Panel>
        <FileBar pdf={pdf} />
        <Reading pdf={pdf} read={async ({ file }, work) => (await import("@/lib/pdf/accessibility")).checkAccess(file, work)} failed="This PDF couldn't be checked." show={(findings) => <Findings findings={findings} file={pdf.file} />} />
      </Panel>
    )}
  </SinglePdf>
);

const GROUPS: { state: Finding["state"]; title: string; icon: LucideIcon; color: string }[] = [
  { state: "bad", title: "Needs work", icon: CircleAlert, color: "text-danger-700" },
  { state: "look", title: "Worth a look", icon: Eye, color: "text-warning-700" },
  { state: "good", title: "Good", icon: CircleCheck, color: "text-success-700" },
];

function Findings({ findings, file }: { findings: Finding[]; file: File }) {
  const bad = findings.filter(({ state }) => state === "bad").length;
  return (
    <div className="grid gap-6">
      {bad ? <Notice tone="warning">{plural(bad, "thing")} in this PDF {bad === 1 ? "makes" : "make"} it hard to use with a screen reader.</Notice> : <Notice tone="success">Nothing that this tool checks is missing. The points at the end still need a person.</Notice>}
      {GROUPS.map(({ state, title, icon: Icon, color }) => {
        const own = findings.filter((one) => one.state === state);
        return own.length > 0 && (
          <section key={state} className="grid gap-2">
            <h2 className="text-base">{title}</h2>
            <ul className="divide-y divide-line border-y border-line text-sm">
              {own.map(({ name, about, tool }) => {
                const help = tool ? toolBySlug(tool) : undefined;
                return (
                  <li key={name} className="flex gap-3 py-3">
                    <Icon className={`mt-0.5 size-4 shrink-0 ${color}`} aria-hidden />
                    <div className="grid min-w-0 gap-1">
                      <h3 className="text-sm font-medium">{name}</h3>
                      <p className="break-words text-muted">{about}</p>
                      {help?.live && (
                        <Link href={`/tools/${help.slug}`} onClick={() => handOff([file])} className="justify-self-start py-1 font-medium text-brand-700 underline underline-offset-2">
                          Open in {help.name}
                        </Link>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <section className="grid gap-2">
        <h2 className="text-base">Check these yourself</h2>
        <ul className="grid list-disc gap-1 pl-5 text-sm text-muted">
          {BY_HAND.map((question) => (
            <li key={question}>{question}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export const DirectionTool = () => <SinglePdf>{(pdf) => <Directions pdf={pdf} />}</SinglePdf>;

const LIES: Record<number, string> = { 90: "Sideways", 180: "Upside down", 270: "Sideways" };

function Directions({ pdf }: { pdf: OnePdf }) {
  const { file, info, thumbnails } = pdf;
  const checker = useJob();
  const runner = useJob();
  const [found, setFound] = useState<Direction[]>();
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set()); // pages that the visitor wants to keep as they are

  const check = () =>
    checker.run(async (work) => {
      setFound(await (await import("@/lib/pdf/direction")).directionsOf(file, work));
      return { outputs: [] };
    });
  const wrong = (found ?? []).flatMap(({ turn }, page) => (turn ? [page] : []));
  const chosen = wrong.filter((page) => !left.has(page));
  const unknown = (found ?? []).flatMap(({ unknown }, page) => (unknown ? [page] : []));
  const fix = () =>
    runner.run(async (work) => {
      const { arrangePages } = await import("@/lib/pdf/arrange");
      const { blob, pages } = await arrangePages(file, found!.map(({ turn }, page) => ({ page, turn: chosen.includes(page) ? turn : 0 })), work);
      return { outputs: [{ name: `${baseName(file.name)}-upright.pdf`, blob, detail: plural(pages, "page") }] };
    });

  const view = <JobView runner={runner} title="Your upright PDF is ready" backLabel="Back" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  if (checker.job.state === "working") {
    return (
      <Panel>
        <JobView runner={checker} title="" backLabel="" />
      </Panel>
    );
  }
  const blind = unknown.length > 0 && <Notice>{namePages(unknown).replace("p", "P")} {unknown.length === 1 ? "has" : "have"} no words that show which way is up. Look at {unknown.length === 1 ? "it" : "them"} yourself. Rotate PDF can turn {unknown.length === 1 ? "it" : "them"}.</Notice>;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      {checker.job.state === "failed" && <JobView runner={checker} title="" backLabel="" />}
      {found && (wrong.length ? <Notice tone="warning">{plural(wrong.length, "page")} of {found.length} {wrong.length === 1 ? "lies" : "lie"} the wrong way. Below you see how {wrong.length === 1 ? "it" : "they"} will look. Select a page to leave it as it is.</Notice> : unknown.length < found.length && <Notice tone="success">{unknown.length ? "All pages with words are" : found.length === 1 ? "The page is" : `All ${found.length} pages are`} the right way up. There&apos;s nothing to change.</Notice>)}
      {found && blind}
      {found ? (
        <PageGrid
          count={info.pages}
          thumbnails={thumbnails}
          onToggle={wrong.length ? (page) => wrong.includes(page) && setLeft(left.has(page) ? left.difference(new Set([page])) : left.union(new Set([page]))) : undefined}
          look={(page) => ({ tone: chosen.includes(page) ? "brand" : "plain", note: LIES[found[page].turn] ?? (found[page].unknown ? "Can't tell" : undefined), turn: chosen.includes(page) ? found[page].turn : 0 })}
        />
      ) : null}
      {view}
      {(!found || wrong.length > 0) && (
        <ActionBar>
          <p className="text-sm text-muted sm:self-center">{found ? "Only turns the pages. Nothing else changes." : `Looks at ${info.pages === 1 ? "the page" : `all ${info.pages} pages`}. A scan takes a few seconds for each page.`}</p>
          {found ? (
            <Button size="lg" onClick={fix} disabled={!chosen.length}>
              Turn {plural(chosen.length, "page")} upright
            </Button>
          ) : (
            <Button size="lg" onClick={check}>
              Check pages
            </Button>
          )}
        </ActionBar>
      )}
    </Panel>
  );
}

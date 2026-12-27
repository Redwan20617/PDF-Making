"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { StatePanel } from "@/components/ui/state-panel";
import { baseName, plural } from "@/lib/format";
import { namePages } from "@/lib/pages";
import type { Found } from "@/lib/pdf/compare";
import { Comparison } from "./comparison";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

export const CompareTool = () => (
  <SinglePdf title="Drop the older version here">
    {(older) => (
      <div className="grid gap-4">
        <Panel>
          <h2 className="text-base">Older version</h2>
          <FileBar pdf={older} />
        </Panel>
        <SinglePdf title="Now drop the newer version here">{(newer) => <Compare older={older} newer={newer} />}</SinglePdf>
      </div>
    )}
  </SinglePdf>
);

// The colors match lib/pdf/compare.ts.
const KINDS: Record<Found["kind"], { name: string; sign: string; about: string }> = {
  changed: { name: "Changed", sign: "bg-[#fde047]", about: "Yellow: changed" },
  added: { name: "Added", sign: "bg-[#86efac]", about: "Green: added" },
  removed: { name: "Removed", sign: "bg-[#f87171]", about: "Red note: removed here" },
  look: { name: "Looks different", sign: "border-2 border-[#2563eb]", about: "Blue frame: looks different" },
};
const Sign = ({ kind }: { kind: Found["kind"] }) => <span className={`inline-block size-3 shrink-0 rounded-sm ${KINDS[kind].sign}`} aria-hidden />;
const short = (text: string) => (text.length > 400 ? `${text.slice(0, 400)}…` : text);

type Made = Awaited<ReturnType<(typeof import("@/lib/pdf/compare"))["comparePdfs"]>>;

function Compare({ older, newer }: { older: OnePdf; newer: OnePdf }) {
  const runner = useJob();
  const [made, setMade] = useState<Made>();
  const compare = () =>
    runner.run(async (work) => {
      const result = await (await import("@/lib/pdf/compare")).comparePdfs(older.file, newer.file, work);
      setMade(result);
      return { outputs: result.found.length ? [{ name: `${baseName(newer.file.name)}-changes.pdf`, blob: result.blob, detail: plural(result.pages[1], "page") }] : [], note: <Notes made={result} /> };
    });

  const { found = [], pages } = made ?? {};
  const view = (
    <JobView runner={runner} title={`${plural(found.length, "change")} found`} backLabel="Back" onStartOver={older.close}>
      {made && found.length > 0 && <Comparison title="Look at the changes" after={made.blob} pages={pages![1]} start={found[0].page} alt="the newer version, with the changes marked" beside={(page) => <Changes found={found.filter((one) => one.page === page)} />} />}
    </JobView>
  );
  if (runner.job.state === "done" && made && !found.length) {
    return (
      <Panel>
        <StatePanel state="success" title="No changes found">
          <Notice>
            <p>Every word of the newer version is also in the older one, in the same order.</p>
            <Notes made={made} />
          </Notice>
          <div className="flex flex-wrap justify-center">
            <Button variant="ghost" onClick={runner.reset}>
              Back
            </Button>
            <Button variant="ghost" onClick={older.close}>
              Start over
            </Button>
          </div>
        </StatePanel>
      </Panel>
    );
  }
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  return (
    <Panel>
      <h2 className="text-base">Newer version</h2>
      <FileBar pdf={newer} />
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">Neither file is changed or uploaded.</p>
        <Button size="lg" onClick={compare}>
          Compare
        </Button>
      </ActionBar>
    </Panel>
  );
}

function Notes({ made: { found, pages: [before, after], unseen, wrong, words } }: { made: Made }) {
  const kinds = (Object.keys(KINDS) as Found["kind"][]).filter((kind) => found.some((one) => one.kind === kind));
  return (
    <div className="grid gap-2 text-left">
      {found.length > 0 && (
        <>
          <p>The changes are on {namePages(found.map(({ page }) => page))} of the newer version. They&apos;re marked as comments, so you can remove them in any PDF app.</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {kinds.map((kind) => (
              <li key={kind} className="flex items-center gap-2">
                <Sign kind={kind} />
                {KINDS[kind].about}
              </li>
            ))}
          </ul>
        </>
      )}
      {before !== after && <p>The older version has {plural(before, "page")}, and the newer one {after}.</p>}
      {!words ? <p>There are no words in these PDFs, only pictures such as scans. The pages were compared by how they look. OCR PDF can turn scans into text first.</p> : unseen > 0 && <p>On {unseen === after ? "these pages" : plural(unseen, "page")}, only the words were compared, not pictures, colors or lines.</p>}
      {wrong.flat().length > 0 && <p>Some pages use an old font that stores other letters than it shows, so their words can look wrong here.</p>}
    </div>
  );
}

function Changes({ found }: { found: Found[] }) {
  if (!found.length) return <p className="text-sm text-muted">Nothing changed on this page.</p>;
  return (
    <ul className="grid gap-4 text-sm">
      {found.map(({ kind, before, after }, i) => (
        <li key={i} className="grid gap-1">
          <p className="flex items-center gap-2 font-medium">
            <Sign kind={kind} />
            {KINDS[kind].name}
          </p>
          {before && <del className="text-muted">{short(before)}</del>}
          {after && <ins className="no-underline">{short(after)}</ins>}
          {kind === "look" && <p className="text-muted">The words are the same, but a picture, a color or a place isn&apos;t.</p>}
        </li>
      ))}
    </ul>
  );
}

"use client";
import { Button } from "@/components/ui/button";
import { baseName, plural } from "@/lib/format";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { LEFTOVERS, LossNotice } from "./loss-notice";
import { PageGrid, PagesField, usePageChoice } from "./page-grid";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

export const ExtractTool = () => <SinglePdf>{(pdf) => <PickPages pdf={pdf} />}</SinglePdf>;
export const RemoveTool = () => <SinglePdf>{(pdf) => <PickPages pdf={pdf} remove />}</SinglePdf>;

/** Saves the chosen pages as a new PDF or, with `remove`, all the others. */
function PickPages({ pdf, remove }: { pdf: OnePdf; remove?: boolean }) {
  const { file, info, thumbnails } = pdf;
  const runner = useJob();
  const choice = usePageChoice(info.pages);
  const kept = remove ? Array.from({ length: info.pages }, (_, page) => page).filter((page) => !choice.has(page)) : choice.pages;

  const save = () =>
    runner.run(async (options) => {
      const { arrangePages } = await import("@/lib/pdf/arrange");
      const { blob, pages, leftovers } = await arrangePages(file, kept.map((page) => ({ page })), options);
      return { outputs: [{ name: `${baseName(file.name)}-${remove ? "shortened" : "extracted"}.pdf`, blob, detail: plural(pages, "page") }], note: leftovers ? LEFTOVERS : undefined };
    });

  const view = <JobView runner={runner} title="Your new PDF is ready" backLabel="Choose other pages" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const nothingLeft = remove && kept.length === 0;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <PagesField
        label={remove ? "Pages to remove" : "Pages to extract"}
        hint={remove ? "Type page numbers, or select pages below." : "Type page numbers, or select pages below. Pages are saved in the order you type them."}
        choice={choice}
      />
      {choice.pages.length > 0 && choice.pages.length < info.pages && <LossNotice infos={[info]} />}
      <PageGrid count={info.pages} thumbnails={thumbnails} onToggle={choice.toggle} look={(page) => ({ tone: choice.has(page) ? (remove ? "danger" : "brand") : "plain" })} />
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center" aria-live="polite">
          {nothingLeft ? "Keep at least one page." : choice.pages.length ? `The new PDF will have ${plural(kept.length, "page")}.` : "No pages selected."}
        </p>
        <Button size="lg" onClick={save} disabled={!choice.pages.length || nothingLeft}>
          {!choice.pages.length ? (remove ? "Remove pages" : "Extract pages") : `${remove ? "Remove" : "Extract"} ${plural(choice.pages.length, "page")}`}
        </Button>
      </ActionBar>
    </Panel>
  );
}

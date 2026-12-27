"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { baseName, plural } from "@/lib/format";
import type { Flat } from "@/lib/pdf/flatten";
import { Comparison } from "./comparison";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { Reading } from "./reading";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

export const FlattenTool = () => <SinglePdf>{(pdf) => <Flatten pdf={pdf} />}</SinglePdf>;

function Flatten({ pdf }: { pdf: OnePdf }) {
  const { file, info } = pdf;
  const runner = useJob();
  const [what, setWhat] = useState<Flat>({ fields: true, comments: true });
  const [after, setAfter] = useState<Blob>();

  const save = (chosen: Flat) =>
    runner.run(async (work) => {
      const { blob, pages, kept, notes } = await (await import("@/lib/pdf/flatten")).flattenPdf(file, chosen, work);
      setAfter(blob);
      const said = [
        notes && `${plural(notes, "comment")} held words that only show when ${notes === 1 ? "it's" : "they're"} opened. Those words aren't in the new file.`,
        kept && `${plural(kept, "comment")} ${kept === 1 ? "has" : "have"} no drawing in the file, so ${kept === 1 ? "it was" : "they were"} left as ${kept === 1 ? "it is" : "they are"}.`,
      ].filter(Boolean);
      return { outputs: [{ name: `${baseName(file.name)}-flat.pdf`, blob, detail: plural(pages, "page") }], note: said.length > 0 && said.join(" ") };
    });

  const view = (
    <JobView runner={runner} title="Your flat PDF is ready" backLabel="Back" onStartOver={pdf.close}>
      {after && <Comparison title="Compare the pages" before={file} after={after} pages={info.pages} name="Flat" />}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <Reading
        pdf={pdf}
        read={async ({ file }) => (await import("@/lib/pdf/flatten")).countLoose(file)}
        failed="The form and comments of this PDF couldn't be read."
        show={({ fields, comments }) => {
          const chosen = { fields: what.fields && fields > 0, comments: what.comments && comments > 0 };
          if (!fields && !comments) return <p className="text-sm">This PDF has no form fields and no comments, so it&apos;s already flat. There&apos;s nothing to change.</p>;
          return (
            <>
              <fieldset className="grid gap-3">
                <legend className="mb-3 text-sm font-medium">Make these part of the page</legend>
                {fields > 0 && <Choice checked={what.fields} onChange={(fields) => setWhat({ ...what, fields })} name={plural(fields, "form field")} about="The answers stay, but nobody can change them. Empty fields become plain paper. A place for a digital signature stays." />}
                {comments > 0 && <Choice checked={what.comments} onChange={(comments) => setWhat({ ...what, comments })} name={plural(comments, "comment")} about="Notes, highlights and drawings stay visible, but can't be moved or deleted. Words that only show when a comment is opened are left out." />}
              </fieldset>
              {view}
              <ActionBar>
                <p className="text-sm text-muted sm:self-center">Links keep working. Your original file stays as it is.</p>
                <Button size="lg" onClick={() => save(chosen)} disabled={!chosen.fields && !chosen.comments}>
                  Flatten PDF
                </Button>
              </ActionBar>
            </>
          );
        }}
      />
    </Panel>
  );
}

const Choice = ({ checked, onChange, name, about }: { checked: boolean; onChange: (checked: boolean) => void; name: string; about: string }) => (
  <label className="flex items-start gap-3 text-sm">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand-600" />
    <span className="grid gap-0.5">
      <span className="font-medium">{name}</span>
      <span className="text-muted">{about}</span>
    </span>
  </label>
);

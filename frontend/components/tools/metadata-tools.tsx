"use client";
import { Check, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { StatePanel } from "@/components/ui/state-panel";
import { baseName, plural } from "@/lib/format";
import { explain } from "@/lib/pdf/error";
import type { Description, Fact } from "@/lib/pdf/metadata";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

export const MetadataTool = () => <SinglePdf locked="read">{(pdf) => <Inspect pdf={pdf} show={(about) => <AllFacts about={about} />} />}</SinglePdf>;
export const PermissionsTool = () => <SinglePdf locked="read">{(pdf) => <Inspect pdf={pdf} show={(about) => <Protection about={about} password={pdf.password} />} />}</SinglePdf>;
export const RemoveMetadataTool = () => <SinglePdf>{(pdf) => <RemoveMetadata pdf={pdf} />}</SinglePdf>;

function Inspect({ pdf, show }: { pdf: OnePdf; show: (about: Description) => ReactNode }) {
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <About pdf={pdf} show={show} />
    </Panel>
  );
}

function About({ pdf: { file, password }, show }: { pdf: OnePdf; show: (about: Description) => ReactNode }) {
  const [about, setAbout] = useState<Description>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let current = true;
    import("@/lib/pdf/metadata")
      .then(({ describePdf }) => describePdf(file, password))
      .then((result) => current && setAbout(result))
      .catch((problem) => current && setError(explain(problem, "The details of this PDF couldn't be read.")));
    return () => {
      current = false;
    };
  }, [file, password]);
  if (error) return <Notice tone="error">{error}</Notice>;
  return about ? show(about) : <StatePanel state="loading" title="Reading the details" />;
}

function Facts({ title, facts, empty }: { title: string; facts: Fact[]; empty?: string }) {
  return (
    <section className="grid content-start gap-2">
      <h2 className="text-base">{title}</h2>
      {facts.length ? (
        <dl className="divide-y divide-line border-y border-line text-sm">
          {facts.map(({ name, value }, index) => (
            <div key={`${name}${index}`} className="grid gap-x-4 py-2 sm:grid-cols-[11rem_1fr]">
              <dt className="break-words text-muted">{name}</dt>
              <dd className="break-words whitespace-pre-line">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}

const Details = ({ about: { details, xmp } }: { about: Description }) => (
  <>
    <Facts title="Document details" facts={details} empty="No title, author or other details are stored." />
    {xmp.length > 0 && <Facts title="Hidden details (XMP)" facts={xmp} />}
  </>
);

const AllFacts = ({ about }: { about: Description }) => (
  <div className="grid gap-8">
    <Facts title="File" facts={[...about.file, { name: "Protection", value: about.encryption ?? "None" }]} />
    <Details about={about} />
    <Facts title="Inside the file" facts={about.contents} />
  </div>
);

function Protection({ about: { encryption, permissions }, password }: { about: Description; password?: string }) {
  if (!encryption) return <Notice tone="success">This PDF has no password and no restrictions. Anyone can print, copy and change it.</Notice>;
  return (
    <div className="grid gap-6">
      <Facts
        title="Protection"
        facts={[
          { name: "Password to open", value: password ? "Yes" : "No" },
          { name: "Encryption", value: encryption },
        ]}
      />
      <section className="grid gap-2">
        <h2 className="text-base">What the owner allows</h2>
        <ul className="divide-y divide-line border-y border-line text-sm">
          {permissions.map(({ name, allowed }) => (
            <li key={name} className="flex items-center justify-between gap-4 py-2">
              {name}
              <span className={`flex items-center gap-1.5 font-medium ${allowed ? "text-success-700" : "text-danger-700"}`}>
                {allowed ? <Check className="size-4" aria-hidden /> : <X className="size-4" aria-hidden />}
                {allowed ? "Allowed" : "Not allowed"}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <Notice>These settings are requests to the app that opens the file. Most apps follow them, but they don&apos;t stop someone who can already open the PDF.</Notice>
    </div>
  );
}

function RemoveMetadata({ pdf }: { pdf: OnePdf }) {
  const { file } = pdf;
  const runner = useJob();
  const clean = () =>
    runner.run(async (options) => {
      const { removeMetadata } = await import("@/lib/pdf/metadata");
      const { blob, pages, removed } = await removeMetadata(file, options);
      return {
        outputs: [{ name: `${baseName(file.name)}-clean.pdf`, blob, detail: plural(pages, "page") }],
        note: removed.length ? `Removed: ${removed.join(", ")}.` : "No metadata was found, so nothing was removed.",
      };
    });

  const view = <JobView runner={runner} title="Your clean PDF is ready" backLabel="Back" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <About
        pdf={pdf}
        show={(about) => (
          <div className="grid gap-8">
            <Details about={about} />
            <Facts title="Photos" facts={about.contents.filter(({ name }) => name.startsWith("Photos"))} />
          </div>
        )}
      />
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">Text, comments and attached files stay as they are. Check them for names too.</p>
        <Button size="lg" onClick={clean}>
          Remove metadata
        </Button>
      </ActionBar>
    </Panel>
  );
}

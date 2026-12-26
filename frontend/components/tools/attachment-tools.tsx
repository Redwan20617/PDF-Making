"use client";
import { Download, Paperclip, Trash2, Undo2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dropzone } from "@/components/ui/dropzone";
import { Notice } from "@/components/ui/notice";
import { StatePanel } from "@/components/ui/state-panel";
import { toast } from "@/components/ui/toast";
import { baseName, formatBytes, plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import type { Attached } from "@/lib/pdf/attachments";
import { explain } from "@/lib/pdf/error";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

export const AttachTool = () => <SinglePdf>{(pdf) => <WithAttached pdf={pdf}>{(attached) => <Change pdf={pdf} attached={attached} />}</WithAttached>}</SinglePdf>;
export const RemoveAttachmentsTool = () => <SinglePdf>{(pdf) => <WithAttached pdf={pdf}>{(attached) => (attached.length ? <Change pdf={pdf} attached={attached} removing /> : <Nothing pdf={pdf} />)}</WithAttached>}</SinglePdf>;
export const AttachmentViewer = () => <SinglePdf locked="read">{(pdf) => <WithAttached pdf={pdf}>{(attached) => (attached.length ? <View pdf={pdf} attached={attached} /> : <Nothing pdf={pdf} />)}</WithAttached>}</SinglePdf>;

function WithAttached({ pdf, children }: { pdf: OnePdf; children: (attached: Attached[]) => ReactNode }) {
  const { file, password } = pdf;
  const [attached, setAttached] = useState<Attached[] | string>();
  useEffect(() => {
    let current = true;
    import("@/lib/pdf/attachments")
      .then(({ listAttached }) => listAttached(file, password))
      .then((all) => current && setAttached(all))
      .catch((error) => current && setAttached(explain(error, "The attached files couldn't be read.")));
    return () => void (current = false);
  }, [file, password]);
  if (typeof attached === "object") return children(attached);
  return (
    <Panel>
      <FileBar pdf={pdf} />
      {attached ? <Notice tone="error">{attached}</Notice> : <StatePanel state="loading" title="Looking for attached files" />}
    </Panel>
  );
}

const Nothing = ({ pdf }: { pdf: OnePdf }) => (
  <Panel>
    <FileBar pdf={pdf} />
    <Notice>No files are attached to this PDF.</Notice>
  </Panel>
);

async function saveFiles({ file, password }: OnePdf, ids: number[]) {
  try {
    const files = await (await import("@/lib/pdf/attachments")).readAttached(file, ids, password);
    const { name, blob } = files.length === 1 ? files[0] : { name: `${baseName(file.name)}-attachments.zip`, blob: await (await import("@/lib/zip")).zip(files) };
    const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  } catch (error) {
    toast(explain(error, "This file couldn't be saved."), "error");
  }
}

function Row({ name, detail, gone, children }: { name: string; detail: string; gone?: boolean; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-control border border-line bg-surface p-2 pl-3">
      <Paperclip className="size-4 shrink-0 text-muted" aria-hidden />
      <div className="min-w-0 flex-1 text-sm">
        <p className={`truncate font-medium ${gone ? "text-muted line-through" : ""}`} title={name}>
          {name}
        </p>
        <p className="text-pretty text-muted">{detail}</p>
      </div>
      {children}
    </li>
  );
}
const detailOf = ({ size, page, about }: Attached) => [size === undefined ? "Size not given" : formatBytes(size), page !== undefined && `pinned to page ${page + 1}`, about].filter(Boolean).join(" · ");
const SaveButton = ({ pdf, one }: { pdf: OnePdf; one: Attached }) => (
  <Button variant="ghost" size="icon" aria-label={`Save ${one.name}`} title="Save this file" onClick={() => saveFiles(pdf, [one.id])}>
    <Download className="size-4" aria-hidden />
  </Button>
);

function View({ pdf, attached }: { pdf: OnePdf; attached: Attached[] }) {
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <ul aria-label="Attached files" className="grid gap-2">
        {attached.map((one) => (
          <Row key={one.id} name={one.name} detail={detailOf(one)}>
            <SaveButton pdf={pdf} one={one} />
          </Row>
        ))}
      </ul>
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">Only open files from people you trust. An attached file can hold a virus, like any download.</p>
        {attached.length > 1 && (
          <Button size="lg" onClick={() => saveFiles(pdf, attached.map(({ id }) => id))}>
            Save all {attached.length} files (ZIP)
          </Button>
        )}
      </ActionBar>
    </Panel>
  );
}

/** `removing` starts with every file marked to go, and has no place to add some. */
function Change({ pdf, attached, removing = false }: { pdf: OnePdf; attached: Attached[]; removing?: boolean }) {
  const { file } = pdf;
  const runner = useJob();
  const [gone, setGone] = useState(() => new Set(removing ? attached.map(({ id }) => id) : []));
  const [added, setAdded] = useState<File[]>([]);

  function add(files: File[]) {
    const total = [file, ...added, ...files].reduce((sum, { size }) => sum + size, 0);
    if (total > LIMITS.totalBytes) return toast(`The PDF and its files can be ${formatBytes(LIMITS.totalBytes)} together. Choose fewer or smaller files.`, "error");
    setAdded([...added, ...files]);
  }
  const toggle = (id: number) => setGone((now) => (now.has(id) ? new Set([...now].filter((one) => one !== id)) : new Set([...now, id])));
  const save = () =>
    runner.run(async (options) => {
      const { changeAttached } = await import("@/lib/pdf/attachments");
      const { blob } = await changeAttached(file, { add: added, remove: [...gone] }, options);
      const count = attached.length - gone.size + added.length;
      return {
        outputs: [{ name: `${baseName(file.name)}-${removing ? "without-attachments" : "with-attachments"}.pdf`, blob, detail: count ? plural(count, "attached file") : "No attached files" }],
        note: added.length ? "Attached files show in the list of attachments of apps such as Adobe Acrobat. Many phone apps don't show them." : undefined,
      };
    });

  const view = <JobView runner={runner} title="Your PDF is ready" backLabel="Change the files" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  const doing = [added.length && `${plural(added.length, "file")} will be attached`, gone.size && `${plural(gone.size, "file")} will be removed`].filter(Boolean).join(", ");
  return (
    <Panel>
      <FileBar pdf={pdf} />
      {!removing && <Dropzone title="Drop the files to attach here" buttonLabel="Choose files" accept="" hint="Any kind of file. They stay on your device." onFiles={add} />}
      {(attached.length > 0 || added.length > 0) && (
        <ul aria-label="Attached files" className="grid gap-2">
          {attached.map((one) => (
            <Row key={one.id} name={one.name} detail={gone.has(one.id) ? "Will be removed" : `In this PDF · ${detailOf(one)}`} gone={gone.has(one.id)}>
              <SaveButton pdf={pdf} one={one} />
              <Button variant="ghost" size="icon" aria-label={`${gone.has(one.id) ? "Keep" : "Remove"} ${one.name}`} title={gone.has(one.id) ? "Keep this file" : "Remove this file"} onClick={() => toggle(one.id)}>
                {gone.has(one.id) ? <Undo2 className="size-4" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
              </Button>
            </Row>
          ))}
          {added.map((one, i) => (
            <Row key={`new ${i}`} name={one.name} detail={`New · ${formatBytes(one.size)}`}>
              <Button variant="ghost" size="icon" aria-label={`Remove ${one.name}`} title="Remove this file" onClick={() => setAdded(added.toSpliced(i, 1))}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </Row>
          ))}
        </ul>
      )}
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">{doing ? `${doing}.` : "Nothing to change yet."}</p>
        <Button size="lg" onClick={save} disabled={!doing}>
          {removing ? "Remove files" : "Save PDF"}
        </Button>
      </ActionBar>
    </Panel>
  );
}

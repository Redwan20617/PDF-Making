"use client";
import { FileText, LockKeyhole } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dropzone } from "@/components/ui/dropzone";
import { Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { StatePanel } from "@/components/ui/state-panel";
import { formatBytes, plural } from "@/lib/format";
import { takeHandedOff } from "@/lib/handoff";
import { LIMITS } from "@/lib/limits";
import type { PdfInfo } from "@/lib/pdf/document";
import { explain, LockedError, PdfError } from "@/lib/pdf/error";
import type { Thumbnails } from "@/lib/pdf/preview";
import { Panel } from "./job";

/** An open PDF. `thumbnails` is missing when the pages can't be drawn, which never stops the work. */
export type OnePdf = {
  file: File;
  info: PdfInfo;
  thumbnails?: Thumbnails;
  close: () => void;
  /** Set when the file is locked. Empty when it opens without a password but has restrictions. */
  password?: string;
};
type State =
  | { step: "choose"; error?: string }
  | { step: "reading"; name: string }
  | { step: "locked"; file: File; restricted: boolean; error?: string }
  | { step: "open"; id: number; pdf: OnePdf };

/** What to do with locked files: turn them away, ask for the password, or ask only when they can't be read without it. */
type Locked = "refuse" | "ask" | "read";

let nextId = 1;

async function open(file: File, maxBytes: number, password?: string): Promise<Omit<OnePdf, "close">> {
  if (file.size > maxBytes) throw new PdfError(`${file.name} is larger than ${formatBytes(maxBytes)}, the most this tool can handle.`);
  const [{ inspectPdf }, { openThumbnails }] = await Promise.all([import("@/lib/pdf/document"), import("@/lib/pdf/preview")]);
  const info = await inspectPdf(file, password);
  return { file, info, password, thumbnails: await openThumbnails(file, password).catch(() => undefined) };
}

/** Lets the visitor choose one PDF, checks it, and hands it to a tool. A new file starts the tool afresh. */
type SingleProps = { locked?: Locked; maxBytes?: number; /** What happens to the file. */ place?: string; /** Asks for the file. */ title?: string; children: (pdf: OnePdf) => ReactNode };

export function SinglePdf({ locked = "refuse", maxBytes = LIMITS.totalBytes, place = "It stays on your device.", title = "Drop your PDF here", children }: SingleProps) {
  const [state, setState] = useState<State>({ step: "choose" });
  const latest = useRef(0);
  useEffect(() => () => void (latest.current = -1), []);
  useEffect(() => (state.step === "open" ? state.pdf.thumbnails?.close : undefined), [state]);

  const choose = (files: File[]) => (files.length > 1 ? setState({ step: "choose", error: "This tool works on one PDF at a time." }) : read(files[0]));

  // A file chosen on another page, such as a form without fields, arrives here.
  const chooseRef = useRef(choose);
  useEffect(() => {
    const files = takeHandedOff();
    if (files.length) chooseRef.current(files);
  }, []);

  async function read(file: File, attempt?: { password: string; restricted: boolean }) {
    const id = (latest.current = nextId++);
    setState({ step: "reading", name: file.name });
    try {
      const pdf = await open(file, maxBytes, attempt?.password);
      if (latest.current !== id) return pdf.thumbnails?.close();
      setState({ step: "open", id, pdf: { ...pdf, close: () => setState({ step: "choose" }) } });
    } catch (error) {
      if (latest.current !== id) return;
      if (error instanceof LockedError && locked !== "refuse") {
        if (error.restricted && locked === "read") return read(file, { password: "", restricted: true });
        return setState({ step: "locked", file, restricted: error.restricted });
      }
      if (attempt?.password && error instanceof PdfError) return setState({ step: "locked", file, restricted: attempt.restricted, error: error.message });
      setState({ step: "choose", error: explain(error, "This file couldn't be read. Try again, or try another file.") });
    }
  }

  if (state.step === "reading") {
    return (
      <Panel>
        <StatePanel state="loading" title={`Reading ${state.name}`} />
      </Panel>
    );
  }
  if (state.step === "locked") {
    const { file, restricted } = state;
    return <AskPassword {...state} onBack={() => setState({ step: "choose" })} onPassword={(password) => read(file, { password, restricted })} />;
  }
  if (state.step === "choose") {
    return (
      <div className="grid gap-4">
        {state.error && <Notice tone="error">{state.error}</Notice>}
        <Dropzone
          title={title}
          buttonLabel="Choose a PDF"
          accept=".pdf,application/pdf"
          multiple={false}
          onFiles={choose}
          hint={`One PDF, up to ${formatBytes(maxBytes)}. ${place}`}
        />
      </div>
    );
  }
  return <Fragment key={state.id}>{children(state.pdf)}</Fragment>;
}

/** Names the open file, with a way to swap it. */
export const FileBar = ({ pdf: { file, info, close }, children }: { pdf: OnePdf; children?: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
    <FileText className="size-5 shrink-0 text-brand-600" aria-hidden />
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-medium" title={file.name}>
        {file.name}
      </p>
      <p className="text-sm text-muted">
        {plural(info.pages, "page")} · {formatBytes(file.size)}
      </p>
    </div>
    <Button variant="ghost" onClick={close}>
      Change file
    </Button>
    {children}
  </div>
);

type AskProps = { file: File; restricted: boolean; error?: string; onBack: () => void; onPassword: (password: string) => void };

function AskPassword({ file, restricted, error, onBack, onPassword }: AskProps) {
  const [password, setPassword] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (password) onPassword(password);
  }
  return (
    <Panel>
      <form onSubmit={submit} className="grid gap-5">
        <div className="flex items-start gap-3">
          <LockKeyhole className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden />
          <div className="min-w-0">
            <p className="truncate font-medium" title={file.name}>
              {file.name}
            </p>
            <p className="text-sm text-muted">
              {restricted
                ? "This PDF opens without a password, but its owner has restricted what you can do with it. Enter the owner's password to remove the restrictions."
                : "This PDF is locked. Enter its password to open it. The password stays on your device."}
            </p>
          </div>
        </div>
        <PasswordFields autoFocus fields={[{ label: restricted ? "Owner's password" : "Password", value: password, onChange: setPassword, error }]} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="lg" disabled={!password}>
            Open PDF
          </Button>
          <Button variant="ghost" size="lg" onClick={onBack}>
            Choose another file
          </Button>
        </div>
      </form>
    </Panel>
  );
}

type PasswordField = { label: string; value: string; onChange: (value: string) => void; hint?: string; error?: string };

export function PasswordFields({ fields, isNew, ...props }: { fields: PasswordField[]; isNew?: boolean; autoFocus?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="grid gap-3">
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map(({ onChange, ...field }) => (
          <Input key={field.label} {...field} {...props} type={shown ? "text" : "password"} onChange={(event) => onChange(event.target.value)} autoComplete={isNew ? "new-password" : "off"} spellCheck={false} />
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm text-muted">
        <input type="checkbox" checked={shown} onChange={(event) => setShown(event.target.checked)} className="size-4 accent-brand-600" />
        Show what I type
      </label>
    </div>
  );
}

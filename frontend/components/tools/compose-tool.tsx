"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dropzone } from "@/components/ui/dropzone";
import { Select, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import type { Family } from "@/lib/editor";
import { baseName, formatBytes, plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import type { ComposeOptions } from "@/lib/pdf/compose";
import { explain } from "@/lib/pdf/error";
import { FAMILIES } from "@/lib/type";
import { Comparison } from "./comparison";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";

const KINDS = {
  text: { name: "text", file: "TXT", accept: ".txt,.text,.log,text/plain" },
  markdown: { name: "Markdown", file: "Markdown", accept: ".md,.markdown,.mdown,.txt,text/markdown,text/plain" },
};

/** Turns a text file, or text that's typed here, into a PDF. */
export function ComposeTool({ kind }: { kind: keyof typeof KINDS }) {
  const { name: words, file, accept } = KINDS[kind];
  const runner = useJob();
  const [text, setText] = useState<string>();
  const [name, setName] = useState("document");
  const [problem, setProblem] = useState<string>();
  const [paper, setPaper] = useState<ComposeOptions["paper"]>("a4");
  const [family, setFamily] = useState<Family>("sans");
  const [size, setSize] = useState(11);
  const [made, setMade] = useState<{ blob: Blob; pages: number }>();

  async function open([one]: File[]) {
    setProblem(undefined);
    if (one.size > LIMITS.textBytes) return setProblem(`${one.name} is ${formatBytes(one.size)}. The limit is ${formatBytes(LIMITS.textBytes)} of text.`);
    try {
      setText(await (await import("@/lib/pdf/compose")).readText(one));
      setName(baseName(one.name));
    } catch (error) {
      setProblem(explain(error, `${one.name} couldn't be opened.`));
    }
  }
  function restart() {
    setText(undefined);
    setName("document");
    runner.reset();
  }

  const make = () =>
    runner.run(async (work) => {
      const { blob, pages, pictured, images } = await (await import("@/lib/pdf/compose")).composePdf(text!, { name, paper, family, size, markdown: kind === "markdown" }, work);
      setMade({ blob, pages });
      const said = [
        pictured && "Some letters, such as emoji, aren't in the fonts of this tool. They were added as pictures, so they can't be searched or copied.",
        images > 0 && `${plural(images, "picture")} of your text ${images === 1 ? "isn't" : "aren't"} in the PDF, only a note where ${images === 1 ? "it belongs" : "they belong"}. A Markdown file doesn't contain its pictures.`,
      ].filter(Boolean);
      return { outputs: [{ name: `${name}.pdf`, blob, detail: plural(pages, "page") }], note: said.length > 0 && said.join(" ") };
    });

  const view = (
    <JobView runner={runner} title="Your PDF is ready" backLabel="Change text or layout" onStartOver={restart}>
      {made && <Comparison title="Look at the new PDF" after={made.blob} pages={made.pages} />}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  if (text === undefined) {
    return (
      <div className="grid gap-4">
        <Dropzone title={`Drop your ${file} file here`} hint={`Up to ${formatBytes(LIMITS.textBytes)}. It stays on your device.`} accept={accept} buttonLabel="Choose file" multiple={false} onFiles={(files) => void open(files)} />
        {problem && <Notice tone="error">{problem}</Notice>}
        <Button variant="ghost" className="justify-self-center" onClick={() => setText("")}>
          Write or paste {words} instead
        </Button>
      </div>
    );
  }
  const long = new Blob([text]).size > LIMITS.textBytes;
  return (
    <Panel>
      <TextArea label={kind === "markdown" ? "Your Markdown" : "Your text"} rows={14} value={text} spellCheck={false} autoFocus={!text} error={long ? `This is more than ${formatBytes(LIMITS.textBytes)} of text. Make two PDFs, and merge them.` : undefined} style={{ fontFamily: kind === "markdown" ? "var(--font-mono, monospace)" : undefined }} onChange={(event) => setText(event.target.value)} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Select label="Page size" value={paper} onChange={(event) => setPaper(event.target.value as typeof paper)}>
          <option value="a4">A4</option>
          <option value="letter">US Letter</option>
        </Select>
        <Select label="Font" hint={kind === "text" ? "Courier style keeps columns made with spaces in line." : undefined} value={family} onChange={(event) => setFamily(event.target.value as Family)}>
          {Object.entries(FAMILIES).map(([key, { label }]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
        <Select label="Letter size" value={size} onChange={(event) => setSize(Number(event.target.value))}>
          {[8, 9, 10, 11, 12, 14, 16, 18].map((points) => (
            <option key={points} value={points}>
              {points}
            </option>
          ))}
        </Select>
      </div>
      {view}
      <ActionBar>
        <Button variant="ghost" onClick={restart}>
          Start over
        </Button>
        <Button size="lg" onClick={make} disabled={!text.trim() || long}>
          Make PDF
        </Button>
      </ActionBar>
    </Panel>
  );
}

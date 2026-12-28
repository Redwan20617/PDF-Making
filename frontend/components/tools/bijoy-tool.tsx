"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { readBijoy } from "@/lib/bijoy";
import { formatBytes, plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import { PdfError } from "@/lib/pdf/error";
import { convertEach, NotConverted } from "./convert-each";
import { FileList, useFileList, type Kind } from "./file-list";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { CopyText } from "./read-text";

const WORD: Kind<object> = {
  name: "Word files (DOCX)",
  accept: ".docx,.doc",
  matches: (file) => /\.docx?$/i.test(file.name),
  max: 20,
  unordered: true,
  async read(file) {
    if (file.size > LIMITS.webBytes) throw new PdfError(`This file is larger than ${formatBytes(LIMITS.webBytes)}, the most this tool can handle.`);
    await (await import("@/lib/office-file")).checkOffice(file, "Word");
    return {};
  },
};

/** Turns text in old Bangla fonts into Unicode: in Word files, or text that's pasted here. */
export function BijoyTool() {
  const list = useFileList(WORD);
  const runner = useJob();
  const [text, setText] = useState<string>();
  const [font, setFont] = useState("Nirmala UI");
  const [made, setMade] = useState<string>();
  const { items, broken, ready } = list;

  if (text !== undefined) return <Pasted text={text} onChange={setText} onBack={() => setText(undefined)} />;

  const convert = () =>
    runner.run(async (work) => {
      const said = { counted: false, drawn: false };
      const { outputs, failed } = await convertEach(items, work, "-unicode.docx", async (file, { onProgress }) => {
        onProgress({ label: "Changing the old letters" });
        const { blob, text, counted, drawn } = await (await import("@/lib/bijoy-word")).wordFromBijoy(file, font);
        said.counted ||= counted;
        said.drawn ||= drawn;
        setMade(text);
        return { blob };
      });
      return {
        outputs,
        note: (
          <div className="grid gap-2 text-left">
            <NotConverted files={failed} />
            <p>The new letters are wider or narrower than the old ones, so lines and pages can break in other places. Look through the file before you use it.</p>
            {said.counted && <p>Numbers that Word counts itself, such as those of pages, lists and notes, are now 1, 2, 3. Only the old font made them look Bangla.</p>}
            {said.drawn && <p>Text in charts, diagrams or WordArt still uses the old font. Change it in Word: paste that text here, and copy the new text back.</p>}
          </div>
        ),
      };
    }, "bijoy-to-unicode.zip");

  const view = (
    <JobView
      runner={runner}
      title={items.length === 1 ? "Your Word file is ready" : "Your Word files are ready"}
      backLabel="Change files or font"
      onStartOver={() => {
        list.clear();
        runner.reset();
      }}
    >
      {made && items.length === 1 && (
        <section className="grid gap-3" aria-label="Check the text">
          <h2 className="text-lg">Check the text</h2>
          <p tabIndex={0} lang="bn" className="max-h-96 overflow-y-auto rounded-control border border-line p-4 break-words whitespace-pre-wrap">
            {made}
          </p>
          <div className="flex justify-end">
            <CopyText made={{ read: [1], texts: [made] }} />
          </div>
        </section>
      )}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const content = (
    <FileList list={list} describe={() => "DOCX"}>
      <Select label="New font for Bangla" hint="A computer without this font shows another Bangla font." value={font} onChange={(event) => setFont(event.target.value)}>
        <option value="Nirmala UI">Nirmala UI, part of Windows</option>
        {["SutonnyOMJ", "Nikosh", "SolaimanLipi", "Kalpurush"].map((name) => (
          <option key={name}>{name}</option>
        ))}
      </Select>
      {view}
      <ActionBar>
        <Button size="lg" onClick={convert} disabled={!ready}>
          {!ready && !broken ? "Checking files" : `Convert ${plural(items.length, "file")}`}
        </Button>
      </ActionBar>
    </FileList>
  );
  if (items.length) return <Panel>{content}</Panel>;
  return (
    <div className="grid gap-4">
      {content}
      <Button variant="secondary" size="lg" className="justify-self-center" onClick={() => setText("")}>
        Paste text instead
      </Button>
    </div>
  );
}

function Pasted({ text, onChange, onBack }: { text: string; onChange: (text: string) => void; onBack: () => void }) {
  const long = new Blob([text]).size > LIMITS.textBytes;
  const parts = long ? [] : readBijoy(text);
  const now = parts.map(({ text }) => text).join("");
  const odd = [...new Set(parts.filter(({ odd }) => odd).map(({ text }) => text))];
  return (
    <Panel>
      <TextArea
        label="Old Bangla text"
        hint="It looks like “evsjv‡`k” here, because this page doesn't use the old font."
        rows={6}
        value={text}
        spellCheck={false}
        autoFocus
        error={long ? `This is more than ${formatBytes(LIMITS.textBytes)} of text. Paste it in parts.` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      <TextArea label="In Unicode" lang="bn" rows={6} readOnly value={now} />
      {/[\u0985-\u09df]/.test(text) ? (
        <Notice>Some of this text is Unicode already. That part stays as it is.</Notice>
      ) : (
        <Notice>English words in this text turn into Bangla letters too, because pasted text doesn&apos;t say which font it was in. A Word file does, so there English stays English.</Notice>
      )}
      {odd.length > 0 && <Notice tone="warning">These signs aren&apos;t part of the old Bangla fonts we know, so they stay as they are: {odd.join(" ")}</Notice>}
      <ActionBar>
        <Button variant="ghost" onClick={onBack}>
          Use a Word file
        </Button>
        {now.trim() && <CopyText made={{ read: [1], texts: [now] }} />}
      </ActionBar>
    </Panel>
  );
}

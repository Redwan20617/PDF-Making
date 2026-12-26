"use client";
import { ListChecks } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import type { Sheet } from "@/lib/editor";
import { isEmpty, sameAnswer, type Field } from "@/lib/form";
import { baseName, plural } from "@/lib/format";
import { labelFor, tidyName, wordsIn } from "@/lib/labels";
import type { Editing } from "@/lib/pdf/editing";
import { fillForm, type Answers } from "@/lib/pdf/form";
import { registerFonts } from "@/lib/type";
import { Opening } from "../editor/opening";
import { Stage, useStage } from "../editor/stage";
import { IconButton } from "../editor/tool-bar";
import { JobView, Panel, useJob } from "../job";
import type { OnePdf } from "../single-pdf";
import { AnswerList } from "./answer-list";
import { FillPage, isFixed, type FillActions, type Spot } from "./fill-page";
import { AdobeOnly, NoFields } from "./no-fields";

type Props = { pdf: OnePdf; onStartOver: () => void };

/** The form, over the whole window, ready to be filled in. */
export const Filler = (props: Props) => (
  <Opening pdf={props.pdf} forms>
    {(reader) => (reader.form!.adobeOnly ? <AdobeOnly pdf={props.pdf} /> : reader.form!.fields.length ? <Form {...props} reader={reader} /> : <NoFields pdf={props.pdf} />)}
  </Opening>
);

type Names = Record<string, { label: string; choices: string[] }>;
const PLAIN = /^(\d*|yes|on|true|choice\d+|option ?\d+|auswahl\d+)$/i; // says nothing about what a box stands for
const ownNames = (field: Field) => ({ label: field.hint || tidyName(field.name), choices: field.places.map(({ label }) => label) });

/** Names from the words on the page, where the form itself doesn't have good ones. */
async function readNames(reader: Editing, fields: Field[], onNames: (names: Names) => void, stopped: () => boolean) {
  for (const page of new Set(fields.flatMap(({ places }) => places.map((place) => place.page)))) {
    const here = fields.filter(({ places }) => places[0].page === page);
    const words = await reader.read(page).then(({ cells }) => wordsIn(cells), () => []);
    if (stopped()) return;
    const taken = fields.flatMap(({ type, places }) => places.filter((place) => place.page === page).map((place) => ({ ...place, ticks: type === "check" || type === "radio" })));
    onNames(Object.fromEntries(here.map((field) => {
      const ticks = field.type === "check" && field.places.length === 1;
      const own = ownNames(field);
      return [field.name, { label: field.hint || labelFor(field.places[0], words, ticks, taken) || own.label, choices: field.places.map((place) => (PLAIN.test(place.label) && labelFor(place, words, true, taken)) || place.label) }];
    })));
  }
}

function Form({ pdf, reader, onStartOver }: Props & { reader: Editing }) {
  const { file, close } = pdf;
  const { fields } = reader.form!;
  const first = useMemo<Answers>(() => Object.fromEntries(fields.map(({ name, answer }) => [name, answer])), [fields]);
  const sheets = useMemo(() => reader.sizes.map((size, page): Sheet => ({ id: page + 1, page, turn: 0, size })), [reader]);
  const [answers, setAnswers] = useState(first);
  const [names, setNames] = useState<Names>({});
  const [active, setActive] = useState<string>();
  const [listed, setListed] = useState(() => matchMedia("(min-width: 1024px)").matches);
  const [saving, setSaving] = useState(false);
  const [fonts, setFonts] = useState(0);
  const runner = useJob();
  const changed = fields.some(({ name }) => !sameAnswer(answers[name], first[name]));
  const stage = useStage({ sheets, runner, changed, onClose: close });
  const { comeCloser, show, working, zoom } = stage;

  useEffect(() => registerFonts(() => setFonts((now) => now + 1)), []);
  useEffect(() => {
    let stopped = false;
    void readNames(reader, fields, (more) => setNames((now) => ({ ...now, ...more })), () => stopped);
    return () => void (stopped = true);
  }, [reader, fields]);

  const on = useMemo<FillActions>(
    () => ({
      answer: (name, answer) => setAnswers((now) => ({ ...now, [name]: answer })),
      focus({ name }, { page, x, y, look, h }) {
        setActive(name);
        const inList = !document.activeElement?.closest("[data-sheet]");
        if (inList) show({ sheet: page + 1, turn: 0 }, [x, y]);
        else if (!document.activeElement?.matches("[type=checkbox], [type=radio]")) comeCloser({ sheet: page + 1, turn: 0, x, y, size: look.size || Math.min(12, h / 1.35) });
      },
    }),
    [show, comeCloser],
  );

  const rows = useMemo(() => fields.map((field) => ({ field, ...(names[field.name] ?? ownNames(field)), answer: answers[field.name] })), [fields, names, answers]);
  const spots = useMemo(() => {
    const pages = sheets.map((): Spot[] => []);
    for (const { field, label, choices, answer } of rows) {
      field.places.forEach((place, at) => pages[place.page].push({ field, place: choices[at] === place.label ? place : { ...place, label: choices[at] }, at, label, answer, active: field.name === active }));
    }
    return pages;
  }, [rows, sheets, active]);

  const open = rows.filter(({ field }) => field.type !== "signature" && !isFixed(field));
  const filled = open.filter(({ answer }) => !isEmpty(answer)).length;
  const missing = open.filter(({ field, answer }) => field.required && isEmpty(answer));

  function showMissing() {
    const [{ field }] = missing;
    setSaving(false);
    show({ sheet: field.places[0].page + 1, turn: 0 }, [field.places[0].x, field.places[0].y]);
    setListed(false);
    requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-sheet] [data-needed]")?.focus());
  }
  function save(lock: boolean) {
    setSaving(false);
    void runner.run(async (options) => {
      const { blob, pages } = await fillForm(file, answers, lock, options);
      return { outputs: [{ name: `${baseName(file.name)}-filled.pdf`, blob, detail: plural(pages, "page") }] };
    });
  }

  if (working) {
    return (
      <Panel>
        <JobView runner={runner} title="Your filled form is ready" backLabel="Keep filling" onStartOver={onStartOver} />
      </Panel>
    );
  }
  return (
    <Stage
      stage={stage}
      label={`Filling in ${file.name}`}
      title={file.name}
      lost="Your answers will be lost."
      actions={
        <>
          <p className="text-sm whitespace-nowrap text-muted tabular-nums" role="status">
            {filled} of {open.length} filled in
          </p>
          <IconButton name="List of fields" icon={ListChecks} aria-pressed={listed} onClick={() => setListed(!listed)} />
          <Button onClick={() => setSaving(true)}>Save PDF</Button>
        </>
      }
      side={
        listed && (
          <aside aria-label="List of fields" className="flex w-80 flex-col border-line bg-surface max-lg:absolute max-lg:inset-0 max-lg:z-10 max-lg:w-auto lg:border-r">
            <AnswerList rows={rows} active={active} on={on} />
            <Button className="m-3 lg:hidden" onClick={() => setListed(false)}>
              Show the pages
            </Button>
          </aside>
        )
      }
    >
      <JobView runner={runner} title="" backLabel="" />
      {sheets.map((sheet, i) => (
        <FillPage key={sheet.id} sheet={sheet} place={i + 1} spots={spots[i]} reader={reader} zoom={zoom} fonts={fonts} on={on} />
      ))}
      <Modal open={saving} onClose={() => setSaving(false)} title="Save the form">
        {saving && <SaveForm missing={missing.length} signed={fields.some(({ signed }) => signed)} onMissing={showMissing} onSave={save} />}
      </Modal>
    </Stage>
  );
}

const WAYS = [
  { lock: false, name: "Keep it fillable", text: "You or others can still change the answers." },
  { lock: true, name: "Lock the answers", text: "They become part of the page, so nobody can type over them. Best for sending." },
];

function SaveForm({ missing, signed, onMissing, onSave }: { missing: number; signed: boolean; onMissing: () => void; onSave: (lock: boolean) => void }) {
  const [lock, setLock] = useState(false);
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(lock);
      }}
    >
      {missing > 0 && (
        <Notice tone="warning">
          {missing === 1 ? "One required field is" : `${missing} required fields are`} still empty. You can save anyway.{" "}
          <button type="button" onClick={onMissing} className="font-medium underline">
            Show {missing === 1 ? "it" : "the first one"}
          </button>
        </Notice>
      )}
      {signed && <Notice tone="warning">This form has a digital signature. It won&apos;t be valid in the new file.</Notice>}
      <fieldset className="grid gap-2">
        <legend className="sr-only">What to do with the answers</legend>
        {WAYS.map((way) => (
          <label key={way.name} className="flex cursor-pointer items-start gap-3 rounded-control border border-line-strong p-3 has-checked:border-brand-600 has-checked:bg-brand-50">
            <input type="radio" name="lock" checked={lock === way.lock} onChange={() => setLock(way.lock)} className="mt-0.5 size-5 accent-brand-600" />
            <span>
              <span className="block text-sm font-medium">{way.name}</span>
              <span className="block text-sm text-muted">{way.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Button type="submit" size="lg">
        Save PDF
      </Button>
    </form>
  );
}

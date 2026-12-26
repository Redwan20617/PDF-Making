"use client";
import { memo, useEffect, useId, useRef } from "react";
import { Notice } from "@/components/ui/notice";
import { plural } from "@/lib/format";
import { isEmpty, shownAs, writeDate, type Answer, type Field } from "@/lib/form";
import { Choices, DatePicker, isFixed, valueFor, type FillActions } from "./fill-page";

export type Row = { field: Field; label: string; /** What each box or circle stands for. */ choices: string[]; answer: Answer };
type Props = { rows: Row[]; active?: string; on: FillActions };

/** Every field with its name, for those who'd rather not look for them on the page. Easier on a phone, and with a screen reader. */
export function AnswerList({ rows, active, on }: Props) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!list.current?.contains(document.activeElement)) void list.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const pages = [...new Set(rows.map(({ field }) => field.places[0].page))];
  return (
    <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
      {rows.some(({ field }) => field.computed) && (
        <div className="pb-4">
          <Notice tone="warning">This form works out some values with its own scripts, which don&apos;t run here. Fill those in yourself. They&apos;re marked below.</Notice>
        </div>
      )}
      <div className="grid gap-6">
        {pages.map((page) => (
          <section key={page} aria-label={`Fields on page ${page + 1}`} className="grid gap-4">
            {pages.length > 1 && <h2 className="border-b border-line pb-1 text-xs font-medium text-muted">Page {page + 1}</h2>}
            {rows.filter(({ field }) => field.places[0].page === page).map((row) => (
              <AnswerRow key={row.field.name} {...row} active={row.field.name === active} on={on} />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

const CONTROL = "w-full rounded-control border border-line-strong bg-surface px-3 text-base text-ink disabled:bg-canvas [&[readonly]]:bg-canvas sm:text-sm";

const AnswerRow = memo(function AnswerRow({ field, label, choices, answer, active, on }: Row & { active: boolean; on: FillActions }) {
  const id = useId();
  const calendar = useRef<HTMLInputElement>(null);
  const fixed = isFixed(field);
  const give = (value: Answer) => on.answer(field.name, value);
  const shared = { id, "aria-required": field.required || undefined, onFocus: () => on.focus(field, field.places[0]) };
  const needed = field.required && !fixed && isEmpty(answer);
  const name = (
    <>
      {label}
      {field.required && <span className={needed ? "text-danger-700" : "text-muted"}> (required)</span>}
      {field.computed && <span className="text-warning-700"> (worked out by a script)</span>}
    </>
  );
  const frame = `grid scroll-my-4 gap-1.5 rounded-control ${active ? "-m-2 bg-accent-50 p-2" : ""}`;

  if (field.type === "signature") {
    return (
      <div data-active={active || undefined} className={frame}>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-sm text-muted">{field.signed ? "Already signed. Saving changes makes this signature invalid." : "A signature field. Sign after you've saved the form."}</p>
      </div>
    );
  }
  if (field.type === "check" && field.places.length === 1) {
    return (
      <label data-active={active || undefined} className={`${frame} min-h-10 grid-cols-[auto_1fr] items-center gap-3 text-sm font-medium`}>
        <input {...shared} type="checkbox" checked={!isEmpty(answer)} disabled={fixed} onChange={(event) => give(event.target.checked ? field.places[0].on : "")} className="size-5 accent-brand-600" />
        <span>{name}</span>
      </label>
    );
  }
  if (field.type === "check" || field.type === "radio") {
    const seen = new Set<string>();
    return (
      <div role={field.type === "radio" ? "radiogroup" : "group"} aria-labelledby={id} data-active={active || undefined} className={frame}>
        <p id={id} className="text-sm font-medium">
          {name}
        </p>
        {field.places.map(({ on: state }, i) =>
          seen.has(state) ? null : (
            <label key={seen.add(state).size} className="flex min-h-9 items-center gap-3 text-sm">
              <input {...shared} id={undefined} type={field.type === "radio" ? "radio" : "checkbox"} name={field.type === "radio" ? `list ${field.name}` : undefined} checked={answer === state} disabled={fixed} onChange={() => give(answer === state ? "" : state)} className="size-5 accent-brand-600" />
              {choices[i]}
            </label>
          ),
        )}
        {!isEmpty(answer) && !field.required && !fixed && field.type === "radio" && (
          <button type="button" onClick={() => give("")} className="justify-self-start text-sm font-medium text-brand-600 hover:underline">
            Clear
          </button>
        )}
      </div>
    );
  }
  const list = field.open ? `${id}-options` : undefined;
  return (
    <div data-active={active || undefined} className={frame}>
      <label htmlFor={id} className="text-sm font-medium break-words">
        {name}
      </label>
      {field.type === "list" || (field.type === "dropdown" && !field.open) ? (
        <select
          {...shared}
          multiple={field.several}
          value={field.several ? [answer].flat() : ([answer].flat()[0] ?? "")}
          disabled={fixed}
          onChange={(event) => give(field.type === "list" ? [...event.target.selectedOptions].map(({ value }) => value).filter((value) => value || field.options.some((one) => !one.value)) : event.target.value)}
          className={`${CONTROL} ${field.several ? "p-1" : "h-11"}`}
        >
          {field.type === "list" && !field.several && isEmpty(answer) && <option value="" />}
          <Choices field={field} answer={answer} />
        </select>
      ) : field.places.some(({ look }) => look.multiline) ? (
        <textarea {...shared} rows={3} value={String(answer)} readOnly={fixed} maxLength={field.most} onChange={(event) => give(event.target.value)} className={`${CONTROL} py-2`} />
      ) : (
        <div className="relative flex">
          <input {...shared} type="text" value={shownAs(field, answer)} readOnly={fixed} maxLength={field.most} placeholder={field.format} list={list} autoComplete="off" onChange={(event) => give(valueFor(field, event.target.value))} className={`${CONTROL} h-11`} />
          {list && (
            <datalist id={list}>
              {field.options.map(({ value, label: text }) => (
                <option key={value} value={text} />
              ))}
            </datalist>
          )}
          {field.format && !fixed && (
            <span className="absolute inset-y-0 right-0 w-11">
              <DatePicker input={calendar} label={label} onPick={(date) => give(writeDate(date, field.format!))} className="absolute inset-0 grid place-items-center text-brand-700" />
            </span>
          )}
        </div>
      )}
      {field.most && <p className="text-xs text-muted">Up to {plural(field.most, "letter")}</p>}
    </div>
  );
});

"use client";
import { CalendarDays, ChevronDown } from "lucide-react";
import { memo, useRef, type CSSProperties } from "react";
import type { Sheet } from "@/lib/editor";
import { isEmpty, layAnswer, shownAs, writeDate, type Answer, type Field, type Place } from "@/lib/form";
import type { Editing } from "@/lib/pdf/editing";
import { cssFamily } from "@/lib/type";
import { Picture, useNear } from "../editor/sheet-view";

export type FillActions = { answer: (name: string, answer: Answer) => void; focus: (field: Field, place: Place) => void };
/** A field where it stands on a page. `at` counts the places of the field. */
export type Spot = { field: Field; place: Place; at: number; label: string; answer: Answer; active: boolean };

/** Values worked out by scripts have to be typed here, even if nobody else may change them. */
export const isFixed = ({ fixed, computed }: Field) => fixed && !computed;

type PageProps = { sheet: Sheet; place: number; spots: Spot[]; reader: Editing; zoom: number; fonts: number; on: FillActions };

/** A page with real input fields where its form has them. */
export function FillPage({ sheet, place, spots, reader, zoom, fonts, on }: PageProps) {
  const box = useRef<HTMLDivElement>(null);
  const near = useNear(box);
  const [width, height] = sheet.size;
  return (
    <div ref={box} data-sheet={sheet.id} className="relative mx-auto bg-white shadow-raised" style={{ width: width * zoom, height: height * zoom }}>
      {near && <Picture reader={reader} page={sheet.page!} zoom={zoom} turn={0} width={width} />}
      <div role="group" aria-label={`Page ${place}`} className="absolute top-0 left-0 size-0" style={{ transform: `scale(${zoom})`, transformOrigin: "0 0", "--zoom": zoom } as CSSProperties}>
        {spots.map(({ field, at, ...spot }) => (
          <Blank key={`${field.name} ${at}`} field={field} at={at} {...spot} fonts={fonts} on={on} />
        ))}
      </div>
    </div>
  );
}

const TINT = "bg-brand-600/8 hover:bg-brand-600/14 focus:bg-brand-600/8 data-active:bg-accent-600/15 data-needed:outline data-needed:outline-dashed data-needed:outline-danger-700/70";

const Blank = memo(function Blank({ field, place, at, label, answer, active, on }: Spot & { /** Changes when a font has loaded, to measure again. */ fonts: number; on: FillActions }) {
  const calendar = useRef<HTMLInputElement>(null);
  const { x, y, w, h, look, edge, ink } = place;
  const fixed = isFixed(field);
  const give = (value: Answer) => on.answer(field.name, value);
  const shared = {
    "aria-label": label,
    "aria-required": field.required || undefined,
    title: field.hint || label,
    "data-active": active || undefined,
    "data-needed": (field.required && !fixed && isEmpty(answer)) || undefined,
    onFocus: () => on.focus(field, place),
  };
  const border = ink ? `inset 0 0 0 ${edge}px ${ink}` : undefined;

  if (field.type === "signature") {
    if (field.signed) return null; // it's part of the picture
    return (
      <div title="Sign after you've saved the form, with an app that can sign PDFs." className="absolute grid place-items-center overflow-hidden bg-warning-50/70 text-warning-700 outline outline-dashed outline-warning-700/50" style={{ left: x, top: y, width: w, height: h, fontSize: Math.min(10, h * 0.6), boxShadow: border }}>
        <span className="truncate">Signature: sign after saving</span>
      </div>
    );
  }

  if (field.type === "check" || field.type === "radio") {
    const ticked = answer === place.on;
    const round = field.type === "radio";
    const copies = field.places.slice(0, at).filter((other) => other.on === place.on).length;
    return (
      // Small boxes can be hit a bit beside them, or a finger would miss.
      <label className="group absolute block cursor-pointer" style={{ left: x, top: y, width: w, height: h }}>
        <span className="absolute" style={{ inset: `min(0px, (${Math.min(w, h)}px - 26px / var(--zoom)) / 2)` }} />
        <input
          type={field.type === "radio" ? "radio" : "checkbox"}
          name={round ? `page ${copies} ${field.name}` : undefined}
          {...shared}
          aria-label={field.places.length > 1 ? `${label}: ${place.label}` : label}
          checked={ticked}
          disabled={fixed}
          onChange={() => give(ticked ? "" : place.on)}
          onClick={() => round && ticked && !field.required && give("")} // a circle can't be cleared any other way
          className={`absolute inset-0 m-0 size-full cursor-pointer appearance-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-600 disabled:cursor-default ${fixed ? "" : TINT} ${round ? "rounded-full" : "rounded-[1px]"}`}
          style={{ boxShadow: border }}
        />
        {ticked && (
          <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
            {round ? <circle cx="50" cy="50" r="27" fill={look.color} /> : <path d="M22 50 42 72 78 26" fill="none" stroke={look.color} strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />}
          </svg>
        )}
      </label>
    );
  }

  const text = field.type === "list" ? "" : shownAs(field, answer);
  const { size, row, pad } = layAnswer(text || field.options[0]?.label || "", look, w, h, edge);
  const grow = Math.max(1, 16 / size); // phones zoom in on fields with letters smaller than 16 pixels
  const cell = look.cells && (w * grow) / look.cells;
  const style: CSSProperties = {
    left: x, top: y, width: w * grow, height: h * grow, transform: `scale(${1 / grow})`, transformOrigin: "0 0",
    padding: look.multiline ? `${(edge + pad / 2) * grow}px ${pad * grow}px` : `0 ${pad * grow}px`,
    fontSize: size * grow, lineHeight: look.multiline ? row : undefined, fontFamily: cssFamily(look.family), fontWeight: look.bold ? 700 : 400, fontStyle: look.italic ? "italic" : undefined, color: look.color, textAlign: look.align,
    boxShadow: ink ? `inset 0 0 0 ${edge * grow}px ${ink}` : undefined,
    ...(cell && { fontFamily: cssFamily("mono"), textAlign: "left", padding: `0 0 0 calc((${cell}px - 1ch) / 2)`, letterSpacing: `calc(${cell}px - 1ch)`, overflow: "hidden", backgroundImage: ink && `linear-gradient(to right, ${ink} ${edge * grow}px, transparent 0)`, backgroundSize: `${cell}px 100%` }),
  };
  const className = `absolute m-0 resize-none appearance-none rounded-[1px] border-0 outline-offset-0 focus:outline-2 focus:outline-brand-600 ${fixed ? "bg-transparent" : TINT}`;

  if (field.type === "dropdown" && !field.open) {
    return (
      <>
        <select {...shared} value={String(answer)} disabled={fixed} onChange={(event) => give(event.target.value)} className={`${className} cursor-pointer disabled:cursor-default disabled:opacity-100`} style={style}>
          <Choices field={field} answer={answer} />
        </select>
        {!fixed && w > 30 && <ChevronDown aria-hidden className="pointer-events-none absolute text-muted" style={{ left: x + w - Math.min(12, h) - 1, top: y + h / 2 - Math.min(12, h) / 2, width: Math.min(12, h), height: Math.min(12, h) }} />}
      </>
    );
  }
  if (field.type === "list") {
    return (
      <select
        {...shared}
        multiple={field.several}
        size={Math.max(2, field.options.length)}
        value={field.several ? [answer].flat() : ([answer].flat()[0] ?? "")}
        disabled={fixed}
        onChange={(event) => give([...event.target.selectedOptions].map(({ value }) => value))}
        className={`${className} disabled:opacity-100`}
        style={{ ...style, padding: 0 }}
      >
        <Choices field={field} answer={answer} />
      </select>
    );
  }
  if (look.multiline) return <textarea {...shared} value={text} readOnly={fixed} maxLength={field.most} spellCheck={false} onChange={(event) => give(event.target.value)} className={`${className} overflow-auto`} style={style} />;
  const list = field.type === "dropdown" ? `options ${field.name} ${at}` : undefined;
  return (
    <>
      <input {...shared} type="text" value={text} readOnly={fixed} maxLength={field.most} placeholder={field.format} list={list} autoComplete="off" spellCheck={false} onChange={(event) => give(valueFor(field, event.target.value))} className={`${className} placeholder:text-muted/60`} style={style} />
      {list && (
        <datalist id={list}>
          {field.options.map(({ value, label }) => (
            <option key={value} value={label} />
          ))}
        </datalist>
      )}
      {field.format && !fixed && w > 50 && isEmpty(answer) && (
        <span className="absolute" style={{ left: x + w - Math.min(14, h), top: y + h / 2 - Math.min(14, h) / 2, width: Math.min(14, h), height: Math.min(14, h) }}>
          <DatePicker input={calendar} label={label} onPick={(date) => give(writeDate(date, field.format!))} className="absolute inset-0 grid size-full place-items-center rounded-[2px] text-brand-700 hover:bg-brand-100 [&>svg]:size-4/5" />
        </span>
      )}
    </>
  );
});

/** The option that someone typed the words of, or the words themselves. */
export const valueFor = ({ type, options }: Field, text: string) => (type === "dropdown" ? (options.find(({ label }) => label === text)?.value ?? text) : text);

export function Choices({ field: { type, options }, answer }: { field: Field; answer: Answer }) {
  const given = String(answer);
  return (
    <>
      {type === "dropdown" && !options.some(({ value }) => value === "") && <option value="">{" "}</option>}
      {type === "dropdown" && given && !options.some(({ value }) => value === given) && <option value={given}>{given}</option>}
      {options.map(({ value, label }, i) => (
        <option key={i} value={value}>
          {label}
        </option>
      ))}
    </>
  );
}

/** A button that opens the device's own calendar. */
export function DatePicker({ input, label, onPick, className }: { input: React.RefObject<HTMLInputElement | null>; label: string; onPick: (date: string) => void; className: string }) {
  return (
    <>
      <input ref={input} type="date" tabIndex={-1} aria-hidden onChange={(event) => event.target.value && onPick(event.target.value)} className="pointer-events-none absolute inset-0 size-full opacity-0" />
      <button type="button" aria-label={`Choose a date: ${label}`} title="Choose a date" onClick={() => input.current!.showPicker()} className={className}>
        <CalendarDays className="size-4.5" aria-hidden />
      </button>
    </>
  );
}

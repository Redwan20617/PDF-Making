"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Progress } from "@/components/ui/progress";
import { StatePanel } from "@/components/ui/state-panel";
import { toast } from "@/components/ui/toast";
import { digits } from "@/lib/bangla";
import { baseName, plural } from "@/lib/format";
import { emptyMargins, LEAST, pulled, type Margins, type Pull } from "@/lib/margins";
import { formatRanges, readNumber } from "@/lib/pages";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { PagesField, usePageChoice } from "./page-grid";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

export const CropTool = () => <SinglePdf>{(pdf) => <Crop pdf={pdf} />}</SinglePdf>;

const SIDES = ["Top", "Right", "Bottom", "Left"];
const MM = 72 / 25.4; // points
const NONE = Array<string>(4).fill(digits(0));
const inMm = (margins: Margins) => margins.map((points) => digits(Math.round((points / MM) * 10) / 10));

function Crop({ pdf }: { pdf: OnePdf }) {
  const { file, info, thumbnails } = pdf;
  const runner = useJob();
  const choice = usePageChoice(info.pages, formatRanges(Array.from({ length: info.pages }, (_, page) => page)));
  const [typed, setTyped] = useState(NONE); // millimeters
  const [sizes, setSizes] = useState<[number, number][]>();
  const [at, setAt] = useState(0);
  const [looking, setLooking] = useState<number>();
  const stopped = useRef(false);
  useEffect(() => {
    let current = true;
    void import("@/lib/pdf/crop").then(({ pageSizes }) => pageSizes(file)).then((all) => current && setSizes(all));
    return () => {
      current = false;
      stopped.current = true;
    };
  }, [file]);

  const pages = [...choice.pages].sort((a, b) => a - b);
  const shown = pages[Math.min(at, pages.length - 1)];
  const margins = typed.map((text) => readNumber(text) * MM) as Margins;
  const [top, right, bottom, left] = margins;
  const wrong = margins.map((value) => !(value >= 0));
  const fits = ([width, height]: [number, number]) => width - left - right >= LEAST - 0.5 && height - top - bottom >= LEAST - 0.5;
  const small = wrong.includes(true) ? undefined : pages.find((page) => sizes && !fits(sizes[page]));
  const changed = margins.some((value) => value > 0);
  const ready = !!sizes && pages.length > 0 && changed && !wrong.includes(true) && small === undefined;

  /** The most that can go from every page without touching what's on it, so that they all keep the same shape. */
  async function trim() {
    stopped.current = false;
    let most: Margins | undefined;
    try {
      const { drawPage } = await import("@/lib/pdf/preview");
      for (const [order, page] of pages.entries()) {
        if (stopped.current) return setLooking(undefined);
        setLooking(order);
        const canvas = await drawPage(thumbnails!.doc!, page, (width, height) => 800 / Math.max(width, height));
        const found = emptyMargins(canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height));
        const [width, height] = sizes![page];
        const here = found?.map((part, side) => part * (side % 2 ? width : height)) as Margins | undefined;
        if (here) most = most ? (most.map((value, side) => Math.min(value, here[side])) as Margins) : here;
      }
      const next = most?.map((value) => Math.max(0, value - 3 * MM)) as Margins | undefined; // leaves a little air
      if (next?.some((value) => value >= MM)) setTyped(inMm(next));
      else toast(most ? "There are no empty margins to trim on these pages." : "These pages are empty.");
    } catch {
      toast("The pages couldn't be read. Set the margins yourself.", "error");
    }
    setLooking(undefined);
  }
  const save = () =>
    runner.run(async (options) => {
      const { cropPdf } = await import("@/lib/pdf/crop");
      const { blob, pages: count } = await cropPdf(file, pages, margins, options);
      return { outputs: [{ name: `${baseName(file.name)}-cropped.pdf`, blob, detail: plural(count, "page") }], note: "What you cut off is hidden, not deleted. Someone with a PDF editor can bring it back." };
    });

  const view = <JobView runner={runner} title="Your cropped PDF is ready" backLabel="Change the crop" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  if (!sizes) return <Panel><StatePanel state="loading" title="Measuring the pages" /></Panel>;

  const size = shown === undefined ? undefined : sizes[shown];
  const mm = (points: number) => Math.round(points / MM);
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <div className="grid gap-6 md:grid-cols-[1fr_18rem]">
        <div className="grid content-start justify-items-center gap-3 rounded-control border border-line bg-canvas p-5">
          {size && <Frame pdf={pdf} page={shown} size={size} margins={wrong.includes(true) || !fits(size) ? [0, 0, 0, 0] : margins} onChange={(next) => setTyped(inMm(next))} />}
          <div className="flex items-center gap-1 text-sm text-muted">
            {pages.length > 1 && (
              <Button variant="ghost" size="icon" aria-label="Previous page" disabled={at === 0} onClick={() => setAt(Math.min(at, pages.length - 1) - 1)}>
                <ChevronLeft className="size-4" aria-hidden />
              </Button>
            )}
            {shown === undefined ? "Choose at least one page." : `Page ${shown + 1}`}
            {pages.length > 1 && (
              <Button variant="ghost" size="icon" aria-label="Next page" disabled={at >= pages.length - 1} onClick={() => setAt(at + 1)}>
                <ChevronRight className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        </div>
        <div className="grid content-start gap-4">
          <p className="text-sm text-muted">Drag the sides or corners of the frame, or type how much to cut off.</p>
          <div className="grid grid-cols-2 gap-4">
            {SIDES.map((side, i) => (
              <Input key={side} label={`${side} (mm)`} inputMode="decimal" value={typed[i]} error={wrong[i] ? "Enter a number." : undefined} onChange={(event) => setTyped((now) => now.with(i, event.target.value))} autoComplete="off" />
            ))}
          </div>
          {looking !== undefined ? (
            <div className="grid gap-3">
              <Progress label={`Looking at page ${looking + 1} of ${pages.length}`} value={looking} max={pages.length} />
              <Button variant="secondary" onClick={() => (stopped.current = true)}>
                Stop
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {thumbnails?.doc && (
                <Button variant="secondary" onClick={trim} disabled={!pages.length}>
                  Trim empty margins
                </Button>
              )}
              <Button variant="ghost" onClick={() => setTyped(NONE)} disabled={typed.every((text) => text === NONE[0])}>
                Reset
              </Button>
            </div>
          )}
          <PagesField label="Pages to crop" hint="They all lose the same margins." choice={choice} />
        </div>
      </div>
      {view}
      <ActionBar>
        <p role="status" className={`text-sm sm:self-center ${small === undefined ? "text-muted" : "text-danger-700"}`}>
          {small !== undefined
            ? `That's too much for page ${small + 1}, which is ${mm(sizes[small][0])} × ${mm(sizes[small][1])} mm. Cut off less, or leave it out.`
            : ready && size
              ? `Page ${shown! + 1} becomes ${mm(size[0] - left - right)} × ${mm(size[1] - top - bottom)} mm. It was ${mm(size[0])} × ${mm(size[1])} mm.`
              : "Nothing to cut off yet."}
        </p>
        <Button size="lg" onClick={save} disabled={!ready || looking !== undefined}>
          Crop PDF
        </Button>
      </ActionBar>
    </Panel>
  );
}

const PULLS: Record<Exclude<Pull, "move">, string> = { n: "cursor-ns-resize", s: "cursor-ns-resize", e: "cursor-ew-resize", w: "cursor-ew-resize", nw: "cursor-nwse-resize", se: "cursor-nwse-resize", ne: "cursor-nesw-resize", sw: "cursor-nesw-resize" };
type FrameProps = { pdf: OnePdf; page: number; size: [number, number]; margins: Margins; onChange: (margins: Margins) => void };

/** A page with the part that stays in a frame. The fields beside it do the same without a mouse. */
function Frame({ pdf: { thumbnails }, page, size, margins, onChange }: FrameProps) {
  const [width, height] = size;
  const area = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ pointer: number; pull: Pull; from: [number, number]; margins: Margins }>(undefined);
  useEffect(() => {
    let current = true;
    const doc = thumbnails?.doc;
    if (!doc) return;
    void import("@/lib/pdf/preview")
      .then(({ drawPage }) => drawPage(doc, page, (wide) => (area.current!.clientWidth * Math.min(devicePixelRatio, 2)) / wide))
      .then((canvas) => {
        canvas.className = "size-full";
        canvas.setAttribute("aria-hidden", "true");
        if (current) holder.current!.replaceChildren(canvas);
      }, () => undefined); // the frame works on an empty sheet too
    return () => void (current = false);
  }, [thumbnails, page]);

  function onPointerDown(event: PointerEvent) {
    const pull = (event.target as Element).closest<HTMLElement>("[data-pull]")?.dataset.pull as Pull | undefined;
    if (!pull || !event.isPrimary || event.button) return;
    event.preventDefault();
    area.current!.setPointerCapture(event.pointerId);
    gesture.current = { pointer: event.pointerId, pull, from: [event.clientX, event.clientY], margins };
  }
  function onPointerMove(event: PointerEvent) {
    const now = gesture.current;
    if (now?.pointer !== event.pointerId) return;
    const scale = width / area.current!.clientWidth;
    onChange(pulled(now.margins, now.pull, (event.clientX - now.from[0]) * scale, (event.clientY - now.from[1]) * scale, size));
  }
  const onPointerUp = () => void (gesture.current = undefined);

  const [top, right, bottom, left] = [margins[0] / height, margins[1] / width, margins[2] / height, margins[3] / width].map((part) => part * 100);
  const cut = margins.some((value) => value > 0);
  const middle = { x: (left + 100 - right) / 2, y: (top + 100 - bottom) / 2 };
  return (
    <div
      ref={area}
      role="img"
      aria-label={`Page ${page + 1}, with a frame around what stays`}
      className="relative select-none"
      style={{ width: `min(100%, calc(70svh * ${width / height}))`, aspectRatio: `${width} / ${height}` }}
      {...{ onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp }}
    >
      <div className="absolute inset-0 overflow-hidden bg-white shadow-raised">
        <div ref={holder} className="absolute inset-0" />
        {/* With nothing cut off, a finger on the page scrolls it. */}
        <div data-pull="move" className={`absolute cursor-move shadow-[0_0_0_9999px_rgb(20_22_43/0.5)] outline-2 outline-brand-600 ${cut ? "touch-none" : ""}`} style={{ inset: `${top}% ${right}% ${bottom}% ${left}%` }} />
      </div>
      {(Object.keys(PULLS) as (keyof typeof PULLS)[]).map((pull) => (
        <div
          key={pull}
          data-pull={pull}
          className={`absolute grid size-9 -translate-1/2 touch-none place-items-center ${PULLS[pull]}`}
          style={{ left: `${pull.includes("w") ? left : pull.includes("e") ? 100 - right : middle.x}%`, top: `${pull.includes("n") ? top : pull.includes("s") ? 100 - bottom : middle.y}%` }}
        >
          <span className="size-3 rounded-full border-2 border-brand-600 bg-white" />
        </div>
      ))}
    </div>
  );
}

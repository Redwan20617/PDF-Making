"use client";
import { Minus, Plus, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "@/components/ui/modal";
import { digits } from "@/lib/bangla";
import { readNumber } from "@/lib/pages";
import { apply, GAP, placeOf, turned, type Point, type Sheet } from "@/lib/editor";
import { isBusyOrDone, type useJob } from "../job";
import { IconButton } from "./tool-bar";

const FULL_SIZE = 4 / 3; // pixels for a point at 100%
const [LEAST, MOST] = [0.25, 6];

type Options = { sheets: Sheet[]; runner: ReturnType<typeof useJob>; /** Something would be lost by leaving. */ changed: boolean; onClose: () => void };
export type StageState = ReturnType<typeof useStage>;

/** Where the visitor is in the document, how close, and how they leave. */
export function useStage({ sheets, runner, changed, onClose }: Options) {
  const scroller = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(sheets[0].id);
  const [leaving, setLeaving] = useState(false);
  const find = (wanted: number) => sheets.findIndex(({ id }) => id === wanted);
  const at = Math.max(0, find(current) < 0 ? find(Math.floor(current)) : find(current)); // a page that was added can be gone again
  const sheetsNow = useRef(sheets);
  useEffect(() => void (sheetsNow.current = sheets), [sheets]);

  // ---- Pages ----

  const jumped = useRef(0);
  const goTo = useCallback((id: number) => {
    jumped.current = performance.now();
    scroller.current?.querySelector(`[data-sheet="${id}"]`)?.scrollIntoView({ block: "start" });
    setCurrent(id);
  }, []);
  function onScroll() {
    if (performance.now() - jumped.current < 250) return; // the last pages can't reach the middle
    const { top, height } = scroller.current!.getBoundingClientRect();
    const all = [...scroller.current!.querySelectorAll<HTMLElement>("[data-sheet]")];
    const seen = all.findLast((one) => one.getBoundingClientRect().top <= top + height / 2);
    if (seen) setCurrent(Number(seen.dataset.sheet));
  }

  // ---- Zoom ----

  const [chosen, setZoom] = useState<number>(); // fits the page to the window until the visitor zooms
  const [room, setRoom] = useState(0);
  const widest = Math.max(...sheets.map(({ size, turn }) => turned(size, turn)[0]));
  const zoom = chosen ?? Math.min(1.6, Math.max(LEAST, room / widest));
  const anchor = useRef<{ page: Element; x: number; y: number; at: [number, number] }>(undefined);
  const zoomNow = useRef(zoom);
  useLayoutEffect(() => {
    zoomNow.current = zoom;
    const held = anchor.current;
    anchor.current = undefined;
    if (!held?.page.isConnected) return;
    const area = held.page.getBoundingClientRect();
    scroller.current!.scrollBy(area.left + held.x * area.width - held.at[0], area.top + held.y * area.height - held.at[1]);
  }, [zoom]);

  /** Zooms, and keeps what's under a point of the screen where it is. */
  const zoomTo = useCallback((next: number | undefined, point?: [number, number]) => {
    const area = scroller.current!.getBoundingClientRect();
    const [x, y] = point ?? [area.left + area.width / 2, area.top + area.height / 2];
    const pages = [...scroller.current!.querySelectorAll("[data-sheet]")];
    const page = pages.findLast((one) => one.getBoundingClientRect().top <= y) ?? pages[0];
    const box = page.getBoundingClientRect();
    anchor.current = { page, x: (x - box.left) / box.width, y: (y - box.top) / box.height, at: [x, y] };
    setZoom(next && Math.min(MOST, Math.max(LEAST, next)));
  }, []);

  /** Small text can't be typed on comfortably, so the page comes closer. */
  const comeCloser = useCallback((item: { sheet: number; turn: number; x: number; y: number; size: number }) => {
    if (item.size * zoomNow.current >= 11) return;
    const area = scroller.current!.getBoundingClientRect();
    const place = sheetsNow.current.find(({ id }) => id === item.sheet)!;
    const [x, y] = apply(placeOf(item, place).matrix, [item.x, item.y]);
    const [width, height] = turned(place.size, place.turn);
    anchor.current = { page: scroller.current!.querySelector(`[data-sheet="${place.id}"]`)!, x: x / width, y: y / height, at: [area.left + 20, area.top + area.height * 0.3] };
    setZoom(Math.min(MOST, 16 / item.size));
  }, []);

  /** Scrolls to a point of a page, unless it can be seen already. */
  const show = useCallback((item: { sheet: number; turn: number }, point: Point) => {
    const target = sheetsNow.current.find(({ id }) => id === item.sheet);
    if (!target) return;
    const area = scroller.current!;
    const page = area.querySelector(`[data-sheet="${item.sheet}"]`)!.getBoundingClientRect();
    const view = area.getBoundingClientRect();
    const [x, y] = apply(placeOf(item, target).matrix, point);
    const [left, top] = [page.left + x * zoomNow.current - view.left, page.top + y * zoomNow.current - view.top];
    jumped.current = performance.now();
    area.scrollBy(left > 0 && left < view.width - 60 ? 0 : left - view.width / 3, top > 70 && top < view.height - 60 ? 0 : top - view.height / 3);
    setCurrent(item.sheet);
  }, []);

  // ---- Leaving ----

  const working = isBusyOrDone(runner);
  const ready = runner.job.state === "done";
  const closeNow = () => {
    if (history.state?.editor) history.back(); // the step that useBackButton added
    onClose();
  };
  const leave = () => (changed ? setLeaving(true) : closeNow());
  useEffect(() => {
    if (!changed || ready) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [changed, ready]);
  const onBack = useRef(leave);
  useEffect(() => void (onBack.current = ready ? runner.reset : working ? runner.cancel : leave));
  useBackButton(onBack);

  return { sheets, scroller, at, sheet: sheets[at], setCurrent, goTo, onScroll, zoom, zoomNow, zoomTo, setRoom, comeCloser, show, working, leave, leaving, setLeaving, closeNow };
}

type StageProps = Omit<ComponentProps<"div">, "title"> & {
  stage: StageState;
  /** What the window is for, and the file it shows. */
  label: string;
  title: string;
  /** At the end of the top row. */
  actions: ReactNode;
  /** Below the top row, or at the bottom of a phone. */
  bar?: ReactNode;
  /** Beside the pages. */
  side?: ReactNode;
  /** Over the pages. */
  over?: ReactNode;
  onBackground?: () => void;
  lost: string;
};

/** A window over the whole page, with the document in the middle. */
export function Stage({ stage, label, title, actions, bar, side, over, onBackground, lost, children, ...props }: StageProps) {
  const { sheets, scroller, at, goTo, onScroll, zoom, zoomNow, zoomTo, setRoom, leave, leaving, setLeaving, closeNow } = stage;
  const root = useRef<HTMLDivElement>(null);
  useWholeWindow(root);

  useEffect(() => {
    const area = scroller.current!;
    const measure = new ResizeObserver(() => setRoom(area.clientWidth - 24));
    measure.observe(area);
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomTo(zoomNow.current * Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) / 200), [event.clientX, event.clientY]);
    };
    // Two fingers zoom and move the page, whatever tool is in use.
    let fingers: { apart: number; zoom: number; middle: [number, number] } | undefined;
    const measureFingers = ([a, b]: TouchList) => ({ apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), middle: [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2] as [number, number] });
    const onTouch = (event: TouchEvent) => {
      if (event.touches.length !== 2) return void (fingers = undefined);
      event.preventDefault();
      const now = measureFingers(event.touches);
      if (!fingers) return void (fingers = { ...now, zoom: zoomNow.current });
      area.scrollBy(fingers.middle[0] - now.middle[0], fingers.middle[1] - now.middle[1]);
      fingers.middle = now.middle;
      zoomTo((fingers.zoom * now.apart) / fingers.apart, now.middle);
    };
    area.addEventListener("wheel", onWheel, { passive: false });
    for (const name of ["touchstart", "touchmove", "touchend", "touchcancel"] as const) area.addEventListener(name, onTouch, { passive: false });
    return () => {
      measure.disconnect();
      area.removeEventListener("wheel", onWheel);
      for (const name of ["touchstart", "touchmove", "touchend", "touchcancel"] as const) area.removeEventListener(name, onTouch);
    };
  }, [scroller, setRoom, zoomNow, zoomTo]);

  return createPortal(
    <div ref={root} role="application" aria-label={label} className="fixed inset-x-0 top-0 z-40 flex h-dvh touch-pan-x touch-pan-y flex-col bg-canvas" {...props}>
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line bg-surface px-2 pt-[env(safe-area-inset-top)] sm:gap-2 sm:px-3">
        <IconButton name="Close the editor" icon={X} onClick={leave} />
        <p className="mr-auto min-w-0 truncate text-sm font-medium max-sm:invisible" title={title}>
          {title}
        </p>
        {actions}
      </header>
      {bar && <div className="order-3 shrink-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:order-none sm:border-t-0 sm:border-b sm:pb-0">{bar}</div>}
      <div className="relative flex min-h-0 flex-1">
        {side}
        <div className="relative min-w-0 flex-1">
          <div ref={scroller} data-scroller onScroll={onScroll} onClick={(event) => event.target === event.currentTarget && onBackground?.()} className="absolute inset-0 overflow-auto overscroll-contain p-3">
            <div className="grid w-fit min-w-full pb-16" style={{ gap: GAP * zoom }}>{children}</div>
          </div>
          {over}
          <div className="absolute right-3 bottom-3 flex items-center rounded-control border border-line bg-surface p-0.5 text-sm shadow-raised">
            <PageField key={at} at={at} count={sheets.length} onGo={(index) => goTo(sheets[index].id)} />
            <span aria-hidden className="mx-1 h-5 w-px bg-line" />
            <IconButton name="Zoom out" icon={Minus} disabled={zoom <= LEAST} onClick={() => zoomTo(zoom / 1.25)} />
            <button type="button" title="Fit to width" aria-label={`Zoom ${Math.round((zoom / FULL_SIZE) * 100)}%. Fit to width`} onClick={() => zoomTo(undefined)} className="h-10 w-13 rounded-control text-muted tabular-nums hover:bg-brand-50 hover:text-brand-700">
              {Math.round((zoom / FULL_SIZE) * 100)}%
            </button>
            <IconButton name="Zoom in" icon={Plus} disabled={zoom >= MOST} onClick={() => zoomTo(zoom * 1.25)} />
          </div>
        </div>
      </div>
      <ConfirmDialog open={leaving} onClose={() => setLeaving(false)} title="Close without saving?" confirmLabel="Close" onConfirm={closeNow}>
        {lost} The original file on your device stays as it is.
      </ConfirmDialog>
    </div>,
    document.body,
  );
}

function PageField({ at, count, onGo }: { at: number; count: number; onGo: (index: number) => void }) {
  return (
    <form
      className="flex items-center gap-1 pl-1.5 text-muted tabular-nums"
      onSubmit={(event) => {
        event.preventDefault();
        const page = readNumber(String(new FormData(event.currentTarget).get("page")));
        if (Number.isInteger(page) && page >= 1 && page <= count) onGo(page - 1);
      }}
    >
      <input name="page" inputMode="numeric" aria-label="Page" defaultValue={digits(at + 1)} autoComplete="off" onFocus={(event) => event.target.select()} className="h-8 w-10 rounded-md border border-line-strong text-center text-base text-ink sm:text-sm" />/ {count}
    </form>
  );
}

/** Fills the window, keeps everything behind it out of reach, and stays above a phone's keyboard. */
function useWholeWindow(root: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const element = root.current!;
    const others = [...document.body.children].filter((one) => one !== element && !one.matches("[aria-live], script, [inert]"));
    others.forEach((one) => one.setAttribute("inert", ""));
    document.documentElement.style.overflow = "hidden";
    const view = visualViewport!;
    const fit = () => {
      if (view.scale !== 1) return;
      element.style.height = `${view.height}px`;
      element.style.transform = `translateY(${view.offsetTop}px)`;
    };
    fit();
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => {
      others.forEach((one) => one.removeAttribute("inert"));
      document.documentElement.style.overflow = "";
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
    };
  }, [root]);
}

/** The phone's back button closes the editor, after asking, instead of leaving the site. */
function useBackButton(onBack: RefObject<() => void>) {
  useEffect(() => {
    const wait = () => history.state?.editor || history.pushState({ editor: true }, "");
    wait();
    const back = () => {
      wait(); // so that it works again after "Cancel"
      onBack.current();
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [onBack]);
}

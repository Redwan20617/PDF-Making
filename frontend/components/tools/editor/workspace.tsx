"use client";
import { Minus, PanelLeft, Plus, Redo2, Search, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { moveItem } from "@/components/ui/sortable";
import { StatePanel } from "@/components/ui/state-panel";
import { toast } from "@/components/ui/toast";
import { apply, isComment, moved, turned, turning, type Item, type Sheet } from "@/lib/editor";
import { changeItem, commit, redo, removedIn, removeSelected, selectedIn, settle, start, undo, type State } from "@/lib/editing-state";
import { baseName, plural } from "@/lib/format";
import { keepsEveryPage } from "@/lib/pages";
import { editPdf } from "@/lib/pdf/edit";
import { openForEditing, type Editing } from "@/lib/pdf/editing";
import { explain } from "@/lib/pdf/error";
import { layOut, registerFonts } from "@/lib/type";
import { isBusyOrDone, JobView, Panel, useJob } from "../job";
import { LEFTOVERS, LossNotice } from "../loss-notice";
import type { OnePdf } from "../single-pdf";
import { FindBar, type Found } from "./find-bar";
import { placeOf } from "./item-view";
import { PagesPanel } from "./pages-panel";
import { SheetView, type Actions, type Looks, type Tool } from "./sheet-view";
import { IconButton, LookBar, ToolButtons } from "./tool-bar";

type Props = { pdf: OnePdf; annotating: boolean; onStartOver: () => void };

/** Reads the file, then opens the editor over the whole window. */
export function Workspace(props: Props) {
  const { file, thumbnails } = props.pdf;
  const [reader, setReader] = useState<Editing | string>();
  useEffect(() => {
    let current = true;
    const opening = thumbnails?.doc ? openForEditing(file, thumbnails.doc) : Promise.reject(new Error("no pages"));
    opening.then((opened) => (current ? setReader(opened) : opened.close()), (error) => current && setReader(explain(error, "The pages of this PDF can't be shown, so it can't be edited here.")));
    return () => {
      current = false;
      void opening.then(({ close }) => close(), () => undefined);
    };
  }, [file, thumbnails]);

  if (typeof reader === "object") return <Editor {...props} reader={reader} />;
  return (
    <Panel>
      <StatePanel state={reader ? "error" : "loading"} title={reader ?? `Opening ${file.name}`}>
        {reader && (
          <Button variant="secondary" onClick={props.pdf.close}>
            Choose another file
          </Button>
        )}
      </StatePanel>
    </Panel>
  );
}

const FULL_SIZE = 4 / 3; // pixels for a point at 100%
const [LEAST, MOST] = [0.25, 6];
const LOOKS: Looks = {
  text: { size: 14, color: "#000000", family: "sans", bold: false, italic: false, align: "left" },
  shape: { shape: "rectangle", color: "#d92d20", thick: 2 },
  draw: { color: "#2447d8", thick: 2 },
  mark: { mark: "highlight", color: "#ffe14d" },
  note: { color: "#ffe14d" },
};
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function Editor({ pdf, annotating, onStartOver, reader }: Props & { reader: Editing }) {
  const { file, info, close } = pdf;
  const runner = useJob();
  const nextId = useRef(info.pages + 1);
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [state, setState] = useState(() => start({ sheets: reader.sizes.map((size, page): Sheet => ({ id: page + 1, page, turn: 0, size })), items: [], removed: {} }));
  const [tool, setTool] = useState<Tool>("select");
  const [looks, setLooks] = useState(LOOKS);
  const [current, setCurrent] = useState(1);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<Found[]>([]);
  const [hit, setHit] = useState(0);
  const [unchangeable, setUnchangeable] = useState<string>();

  const { present, past, future, pending, typing } = state;
  const { sheets } = present;
  const selected = selectedIn(state);
  const removed = useMemo(() => removedIn({ present, pending } as State), [present, pending]);
  const at = Math.max(0, sheets.findIndex(({ id }) => id === current));
  const sheet = sheets[at];
  const changed = past.length > 0;
  const working = isBusyOrDone(runner);

  // Comments come last, because that's where other readers draw them: over the page.
  const itemsOn = useMemo(() => {
    const all = pending ? [...present.items, pending.item] : present.items;
    const lists = new Map<number, Item[]>();
    for (const item of [...all.filter((one) => !isComment(one, annotating)), ...all.filter((one) => isComment(one, annotating))]) lists.set(item.sheet, [...(lists.get(item.sheet) ?? []), item]);
    return ({ id }: Sheet) => lists.get(id) ?? [];
  }, [present.items, pending, annotating]);
  const removedOn = ({ page }: Sheet) => (page === null ? undefined : removed[page]);

  const choose = (next: Tool) => {
    setState(settle);
    setTool(next);
  };
  const on = useMemo<Actions>(
    () => ({
      nextId: () => nextId.current++,
      select: (item) => setState((now) => (item && item.id === now.selected && !now.typing ? now : { ...settle(now), selected: item?.id })),
      hold(item, typing, shows) {
        setState((now) => ({ ...settle(now), pending: { item, shows }, selected: item.id, typing }));
        if (!shows) setTool("select");
      },
      add(item, then) {
        setState((now) => {
          const settled = settle(now);
          return { ...commit(settled, { items: [...settled.present.items, item] }), selected: then && item.id };
        });
        if (then) setTool("select");
        if (then === "comment") setCommenting(true);
      },
      change: (item, key) => setState((now) => changeItem(now, item, key)),
      open(item) {
        if (item.kind === "text") setState((now) => ({ ...now, selected: item.id, typing: true }));
        else if (isComment(item, annotating)) setCommenting(true);
      },
      // It stays selected, so that its look can still be changed.
      stopTyping: () => setState((now) => {
        const item = selectedIn(now);
        return item?.kind === "text" && item.text.trim() ? { ...now, typing: false, key: undefined } : settle(now);
      }),
    }),
    [annotating],
  );

  // ---- Pages ----

  const jumped = useRef(0);
  const goTo = useCallback((id: number) => {
    jumped.current = performance.now();
    scroller.current?.querySelector(`[data-sheet="${id}"]`)?.scrollIntoView({ block: "start" });
    setCurrent(id);
  }, []);
  const changeSheets = (next: Sheet[], show = sheet.id) => {
    setState((now) => {
      const settled = settle(now);
      const there = new Set(next.map(({ id }) => id));
      return commit(settled, { sheets: next, items: settled.present.items.filter((item) => there.has(item.sheet)) });
    });
    setCurrent(show);
    requestAnimationFrame(() => requestAnimationFrame(() => goTo(show))); // once it's there
  };
  const complete = keepsEveryPage(sheets, info.pages);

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

  useEffect(() => {
    const area = scroller.current;
    if (!area) return;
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
  }, [zoomTo, working]);

  // ---- Search ----

  const showHit = useCallback((all: Found[], index: number) => {
    const one = all[index];
    const target = one && sheetsNow.current.find(({ id }) => id === one.sheet);
    if (!target) return;
    const area = scroller.current!;
    const page = area.querySelector(`[data-sheet="${one.sheet}"]`)!.getBoundingClientRect();
    const view = area.getBoundingClientRect();
    const [x, y] = apply(placeOf(one, target).matrix, [one.boxes[0].x, one.boxes[0].y]);
    const [left, top] = [page.left + x * zoomNow.current - view.left, page.top + y * zoomNow.current - view.top];
    jumped.current = performance.now();
    area.scrollBy(left > 0 && left < view.width - 60 ? 0 : left - view.width / 3, top > 70 && top < view.height - 60 ? 0 : top - view.height / 3);
    setCurrent(one.sheet);
    setHit(index);
  }, []);
  const sheetsNow = useRef(sheets);
  useEffect(() => void (sheetsNow.current = sheets), [sheets]);
  const lastFound = useRef(0);
  const onFound = useCallback((all: Found[]) => {
    setFound(all);
    // Starts at the page that's open, but stays put when only the page changed.
    if (all.length && !lastFound.current) showHit(all, 0);
    else setHit((now) => Math.min(now, Math.max(0, all.length - 1)));
    lastFound.current = all.length;
  }, [showHit]);
  const closeFind = () => {
    setFinding(false);
    setFound([]);
    lastFound.current = 0;
  };
  const hitsOn = useMemo(() => {
    const lists = new Map<number, (Found & { current: boolean })[]>();
    found.forEach((one, i) => lists.set(one.sheet, [...(lists.get(one.sheet) ?? []), { ...one, current: i === hit }]));
    const none: (Found & { current: boolean })[] = [];
    return ({ id }: Sheet) => lists.get(id) ?? none;
  }, [found, hit]);

  // ---- Changing words of the PDF ----

  useEffect(() => {
    if (tool !== "edit" || !sheet || sheet.page === null) return setUnchangeable(undefined);
    let active = true;
    void reader.read(sheet.page).catch(() => undefined).then((text) => {
      if (!active) return;
      setUnchangeable(text?.lines.length ? undefined : text?.cells.length ? "The words on this page are stored in a way that can't be changed here. You can add new text." : "This page has no words to change. It may be a scan or a picture. You can add new text.");
    });
    return () => void (active = false);
  }, [tool, sheet, reader]);
  useEffect(() => {
    if (tool !== "edit") return;
    let active = true;
    // More pages show more letters of each font. shortcut: the first 100 pages, read more if people miss letters in long files.
    void (async () => {
      for (let page = 0; active && page < Math.min(100, info.pages); page++) await reader.read(page).catch(() => undefined);
    })();
    return () => void (active = false);
  }, [tool, reader, info.pages]);

  const [fonts, setFonts] = useState(0);
  useEffect(() => registerFonts(() => setFonts((now) => now + 1)), []);

  const warning =
    selected?.kind === "text" && selected.line && selected.text && layOut(selected, Infinity).replaced ? "The PDF's own font doesn't have all these letters, so this line uses a similar one."
    : selected?.kind === "shape" && selected.fill && !annotating ? "A shape covers what's under it, but doesn't remove it from the file."
    : selected ? undefined : unchangeable;

  // Small text can't be typed on comfortably, so the page comes closer.
  const typed = typing && selected?.kind === "text" ? selected : undefined;
  useEffect(() => {
    if (!typed || typed.size * zoomNow.current >= 11) return;
    const area = scroller.current!.getBoundingClientRect();
    const place = sheetsNow.current.find(({ id }) => id === typed.sheet)!;
    const { matrix } = placeOf(typed, place);
    const [x, y] = apply(matrix, [typed.x, typed.y]);
    const [width, height] = turned(place.size, place.turn);
    anchor.current = { page: scroller.current!.querySelector(`[data-sheet="${place.id}"]`)!, x: x / width, y: y / height, at: [area.left + 20, area.top + area.height * 0.3] };
    setZoom(Math.min(MOST, 16 / typed.size));
  }, [typed?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Images ----

  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  async function addImage(image?: File) {
    if (!image) return;
    const url = URL.createObjectURL(image);
    urls.current.push(url);
    const picture = new Image();
    picture.src = url;
    const fits = ["image/jpeg", "image/png"].includes(image.type) && (await picture.decode().then(() => picture.naturalWidth > 0, () => false));
    if (!fits) return toast(`${image.name} isn't a JPG or PNG picture that can be opened.`, "error");
    const [width, height] = turned(sheet.size, sheet.turn);
    const scale = Math.min(0.75, (width * 0.6) / picture.naturalWidth, (height * 0.6) / picture.naturalHeight);
    const [w, h] = [picture.naturalWidth * scale, picture.naturalHeight * scale];
    // In the middle of what's on the screen.
    const view = scroller.current!.getBoundingClientRect();
    const page = scroller.current!.querySelector(`[data-sheet="${sheet.id}"]`)!.getBoundingClientRect();
    const middle = ([low, high]: number[], [from, to]: number[], size: number, whole: number) => Math.min(whole - size, Math.max(0, (Math.max(low, from) + Math.min(high, to)) / 2 / zoom - from / zoom - size / 2));
    on.add({ id: on.nextId(), sheet: sheet.id, turn: sheet.turn, kind: "image", file: image, url, w, h, x: middle([view.left, view.right], [page.left, page.right], w, width), y: middle([view.top, view.bottom], [page.top, page.bottom], h, height) }, "select");
  }

  // ---- The selected thing ----

  function duplicate() {
    if (!selected) return;
    const copy = { ...moved(selected, 12, 12), id: nextId.current++ };
    setState((now) => ({ ...commit(now, { items: [...now.present.items, copy] }), pending: undefined, selected: copy.id, typing: false }));
  }
  const order = (front: boolean) => setState((now) => {
    const item = selectedIn(now)!;
    const { present: draft } = now.pending ? changeItem(now, item) : now;
    const others = draft.items.filter(({ id }) => id !== item.id);
    return { ...commit(now, { ...draft, items: front ? [...others, item] : [item, ...others] }), pending: undefined };
  });
  const remove = () => setState(removeSelected);

  // ---- Leaving, keys, and the window ----

  const closeNow = () => {
    if (history.state?.editor) history.back(); // the step that useBackButton added
    close();
  };
  const leave = () => (changed ? setLeaving(true) : closeNow());
  const keys = useRef<(event: KeyboardEvent) => void>(undefined);
  useEffect(() => {
    keys.current = (event) => {
      const target = event.target as Element;
      if (working || target.closest("dialog")) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (command && key === "f") {
        event.preventDefault();
        return setFinding(true);
      }
      if (event.key === "Escape") {
        if (target.closest("[role=search]")) return;
        event.preventDefault();
        if (typing || selected) return typing ? on.stopTyping() : on.select();
        return setTool("select");
      }
      if (target.closest("input, textarea, select")) return;
      if (command && (key === "z" || key === "y")) {
        event.preventDefault();
        return setState(key === "y" || event.shiftKey ? redo : undo);
      }
      if (!selected || command) return;
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        remove();
      } else if (event.key === "Enter" && target.closest("[data-item]")) {
        event.preventDefault();
        on.open(selected);
      } else if (ARROWS[event.key] && selected.kind !== "mark" && !target.closest("button")) {
        event.preventDefault();
        const place = sheets.find(({ id }) => id === selected.sheet)!;
        const [a, b, c, d] = turning(selected.turn - place.turn, 0, 0);
        const [dx, dy] = apply([a, b, c, d, 0, 0], ARROWS[event.key]).map((step) => step * (event.shiftKey ? 10 : 1));
        on.change(moved(selected, dx, dy), `move ${selected.id}`);
      }
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keys.current!(event);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  const ready = runner.job.state === "done";
  useEffect(() => {
    if (!changed || ready) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [changed, ready]);
  const onBack = useRef(leave);
  useEffect(() => void (onBack.current = ready ? runner.reset : working ? runner.cancel : leave));
  useBackButton(onBack);
  useWholeWindow(root, !working);

  const save = () => {
    const draft = settle(state).present;
    setState(settle);
    void runner.run(async (options) => {
      const { blob, pages, leftovers } = await editPdf(file, draft, annotating, options);
      return { outputs: [{ name: `${baseName(file.name)}-${annotating ? "annotated" : "edited"}.pdf`, blob, detail: plural(pages, "page") }], note: leftovers ? LEFTOVERS : undefined };
    });
  };

  if (working) {
    return (
      <Panel>
        <JobView runner={runner} title={annotating ? "Your annotated PDF is ready" : "Your edited PDF is ready"} backLabel="Keep editing" onStartOver={onStartOver} />
      </Panel>
    );
  }
  return createPortal(
    <div
      ref={root}
      role="application"
      aria-label={`Editing ${file.name}`}
      className="fixed inset-x-0 top-0 z-40 flex h-dvh touch-pan-x touch-pan-y flex-col bg-canvas"
      onPaste={(event) => {
        const image = !annotating && [...event.clipboardData.files].find(({ type }) => type.startsWith("image/"));
        if (!image) return;
        event.preventDefault();
        void addImage(image);
      }}
      onDragOver={(event) => event.dataTransfer.types.includes("Files") && event.preventDefault()}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault(); // or the browser would open the file, and everything here would be lost
        if (!annotating) void addImage(event.dataTransfer.files[0]);
      }}
    >
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line bg-surface px-2 pt-[env(safe-area-inset-top)] sm:gap-2 sm:px-3">
        <IconButton name="Close the editor" icon={X} onClick={leave} />
        <p className="mr-auto min-w-0 truncate text-sm font-medium max-sm:invisible" title={file.name}>
          {file.name}
        </p>
        <IconButton name="Undo" icon={Undo2} disabled={!past.length} onClick={() => setState(undo)} />
        <IconButton name="Redo" icon={Redo2} disabled={!future.length} onClick={() => setState(redo)} />
        <IconButton name="Search" icon={Search} aria-pressed={finding} onClick={() => (finding ? closeFind() : setFinding(true))} />
        <IconButton name="Pages" icon={PanelLeft} aria-pressed={pagesOpen} className="lg:hidden" onClick={() => setPagesOpen(!pagesOpen)} />
        <Button onClick={save} disabled={!changed}>
          Save PDF
        </Button>
      </header>

      <div className="order-3 shrink-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:order-none sm:border-t-0 sm:border-b sm:pb-0">
        <div className="flex flex-col-reverse sm:flex-col">
          <ToolButtons tool={tool} annotating={annotating} onTool={choose} onImage={() => picker.current?.click()} />
          <div className="flex border-line max-sm:border-b sm:border-t">
            <LookBar
              tool={tool}
              looks={looks}
              onLooks={setLooks}
              item={selected}
              annotating={annotating}
              onItem={on.change}
              onDuplicate={duplicate}
              onDelete={remove}
              onOrder={order}
              onComment={() => setCommenting(true)}
              hint={tool === "select" && !present.items.length ? (annotating ? "Choose a tool to start." : "Choose a tool to add something, or Edit text to change words of the PDF.") : undefined}
            />
          </div>
        </div>
        <input
          ref={picker}
          type="file"
          hidden
          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          aria-label="Choose an image"
          onChange={(event) => {
            void addImage(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>

      <div className="relative flex min-h-0 flex-1">
        <nav aria-label="Pages" className={`flex-col border-line bg-surface max-lg:absolute max-lg:inset-0 max-lg:z-10 lg:flex lg:w-44 lg:border-r ${pagesOpen ? "flex" : "hidden"}`}>
          <PagesPanel
            sheets={sheets}
            current={sheet.id}
            reader={reader}
            itemsOn={itemsOn}
            removedOn={removedOn}
            onGo={goTo}
            onMove={(from, to) => changeSheets(moveItem(sheets, from, to), sheets[from].id)}
            onTurn={() => changeSheets(sheets.map((one) => (one === sheet ? { ...one, turn: (one.turn + 90) % 360 } : one)))}
            onAdd={() => {
              const id = nextId.current++;
              changeSheets(sheets.toSpliced(at + 1, 0, { id, page: null, turn: 0, size: turned(sheet.size, sheet.turn) }), id);
            }}
            onDelete={() => changeSheets(sheets.filter((one) => one !== sheet), (sheets[at + 1] ?? sheets[at - 1]).id)}
          >
            {!complete && (info.hasBookmarks || info.hasForm) && (
              <div className="pb-3">
                <LossNotice infos={[info]} />
              </div>
            )}
          </PagesPanel>
          <Button className="m-3 lg:hidden" onClick={() => setPagesOpen(false)}>
            Done
          </Button>
        </nav>

        <div className="relative min-w-0 flex-1">
          <div ref={scroller} data-scroller onScroll={onScroll} onClick={(event) => event.target === event.currentTarget && on.select()} className="absolute inset-0 overflow-auto overscroll-contain p-3">
            <div className="grid w-fit min-w-full gap-4 pb-16">
              <JobView runner={runner} title="" backLabel="" />
              {sheets.map((one, index) => (
                <SheetView
                  key={one.id}
                  sheet={one}
                  place={index + 1}
                  items={itemsOn(one)}
                  removed={removedOn(one)}
                  reader={reader}
                  zoom={zoom}
                  tool={tool}
                  looks={looks}
                  selected={selected?.sheet === one.id ? selected : undefined}
                  typing={typing && selected?.sheet === one.id}
                  hits={hitsOn(one)}
                  fonts={fonts}
                  on={on}
                />
              ))}
            </div>
          </div>
          <div role="status" className="pointer-events-none absolute inset-x-3 top-3 z-10 mx-auto w-fit max-w-lg">
            {warning && (
              <div className="rounded-control shadow-raised">
                <Notice tone="warning">{warning}</Notice>
              </div>
            )}
          </div>
          {finding && <FindBar reader={reader} sheets={sheets} items={present.items} removed={present.removed} found={found} at={hit} onFound={onFound} onMove={(to) => showHit(found, (to + found.length) % found.length)} onClose={closeFind} />}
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

      <Modal open={commenting && !!selected} onClose={() => setCommenting(false)} title="Comment">
        {selected && commenting && (
          <CommentForm
            note={selected.note}
            onSave={(note) => {
              if (note !== (selected.note ?? "")) on.change({ ...selected, note: note || undefined });
              setCommenting(false);
            }}
          />
        )}
      </Modal>
      <ConfirmDialog open={leaving} onClose={() => setLeaving(false)} title="Close without saving?" confirmLabel="Close" onConfirm={closeNow}>
        Your changes will be lost. The original file on your device stays as it is.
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
        const page = Number(new FormData(event.currentTarget).get("page"));
        if (Number.isInteger(page) && page >= 1 && page <= count) onGo(page - 1);
      }}
    >
      <input name="page" inputMode="numeric" aria-label="Page" defaultValue={at + 1} autoComplete="off" onFocus={(event) => event.target.select()} className="h-8 w-10 rounded-md border border-line-strong text-center text-base text-ink sm:text-sm" />/ {count}
    </form>
  );
}

function CommentForm({ note, onSave }: { note?: string; onSave: (note: string) => void }) {
  const [text, setText] = useState(note ?? "");
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(text.trim());
      }}
    >
      <textarea autoFocus aria-label="Comment" value={text} onChange={(event) => setText(event.target.value)} rows={5} className="w-full rounded-control border border-line-strong bg-surface p-3 text-base" />
      <Button type="submit" className="justify-self-end">
        Save comment
      </Button>
    </form>
  );
}

/** Fills the window, keeps everything behind it out of reach, and stays above a phone's keyboard. */
function useWholeWindow(root: React.RefObject<HTMLDivElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const element = root.current;
    if (!open || !element) return;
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
  }, [root, open]);
}

/** The phone's back button closes the editor, after asking, instead of leaving the site. */
function useBackButton(onBack: React.RefObject<() => void>) {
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

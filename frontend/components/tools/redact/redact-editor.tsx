"use client";
import { MousePointer2, Redo2, Search, SquareDashed, TextCursor, Trash2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { coversOf, isCovered, padded, repeatsOn } from "@/lib/covers";
import type { Draft, Item, Sheet } from "@/lib/editor";
import { commit, redo, settle, undo } from "@/lib/editing-state";
import { baseName, plural } from "@/lib/format";
import { namePages } from "@/lib/pages";
import type { Editing } from "@/lib/pdf/editing";
import { redactPdf } from "@/lib/pdf/redact";
import { FindBar, missedPages, useFind, wordsAt, type Found } from "../editor/find-bar";
import { Opening } from "../editor/opening";
import { describe, SheetView, type Actions, type Looks } from "../editor/sheet-view";
import { Stage, useStage } from "../editor/stage";
import { IconButton, ToolButtons, type ToolButton } from "../editor/tool-bar";
import { useDraft } from "../editor/use-draft";
import { isBusyOrDone, JobView, Panel, useJob } from "../job";
import { LossNotice } from "../loss-notice";
import type { OnePdf } from "../single-pdf";

type Props = { pdf: OnePdf; onStartOver: () => void };

/** Covers words and areas of a PDF, over the whole window, then makes a file without them. */
export const RedactEditor = (props: Props) => (
  <Opening pdf={props.pdf} everything>
    {(reader) => <Edit {...props} reader={reader} />}
  </Opening>
);

type Tool = "select" | "words" | "area" | "find";
const TOOLS: ToolButton<Tool>[] = [
  { tool: "select", name: "Select", icon: MousePointer2, hint: "Select a black box to move, resize or delete it." },
  { tool: "words", name: "Cover words", icon: TextCursor, hint: "Drag over the words that should go." },
  { tool: "area", name: "Cover area", icon: SquareDashed, hint: "Drag a box over a picture, a signature or anything else." },
  { tool: "find", name: "Find words", icon: Search },
];
const BLACK = "#000000";
const LOOKS = { mark: { mark: "highlight", color: BLACK, cover: true }, shape: { shape: "rectangle", color: BLACK, fill: BLACK, thick: 0, cover: true } } as const;
// Kept outside, because a search starts over when it gets a new list.
const [NO_ITEMS, NOTHING_REMOVED]: [Item[], Draft["removed"]] = [[], {}];

function Edit({ pdf, onStartOver, reader }: Props & { reader: Editing }) {
  const { file, info, close } = pdf;
  const runner = useJob();
  const [tool, setTool] = useState<Tool>("select");
  const [asking, setAsking] = useState(false);
  const { state, setState, selected, on: actions, nextId, remove } = useDraft({
    first: () => ({ sheets: reader.sizes.map((size, page): Sheet => ({ id: page + 1, page, turn: 0, size })), items: [], removed: {} }),
    busy: isBusyOrDone(runner),
    onPlaced: () => setTool("select"),
    onOpen: () => undefined,
    onEscape: () => setTool("select"),
    onFind: () => setFinding(true),
  });
  const on = useMemo<Actions>(
    () => ({
      ...actions,
      // The tool stays in use, because there's often more to cover.
      add(item) {
        if (item.kind !== "mark") return actions.add(item);
        const { id, sheet, turn, boxes } = item;
        actions.add(!item.text && boxes.length === 1 ? { id, sheet, turn, kind: "shape", ...boxes[0], ...LOOKS.shape } : { ...item, boxes: boxes.map(padded) });
      },
    }),
    [actions],
  );
  const { sheets, items } = state.present;
  const covers = useMemo(() => coversOf(items), [items]);
  const stage = useStage({ sheets, runner, changed: items.length > 0, onClose: close });
  const { zoom, working, show } = stage;
  const { finding, setFinding, hitsOn, bar } = useFind(show);
  const open = useMemo(() => bar.found.filter((one) => !isCovered(one, covers)), [bar.found, covers]);
  const pages = sheets.flatMap(({ id }, index) => (covers.has(id) ? [index] : []));

  function choose(next: Tool) {
    setState(settle);
    if (next === "find") setFinding(true);
    else setTool(next);
  }
  function cover(spots: Found[]) {
    const added = spots.map(({ sheet, turn, text, boxes }): Item => ({ id: nextId.current++, sheet, turn, kind: "mark", text, boxes: boxes.map(padded), ...LOOKS.mark }));
    setState((now) => commit(settle(now), { items: [...now.present.items, ...added] }));
  }
  function save() {
    setAsking(false);
    void runner.run(async (options) => {
      const { blob, pictures } = await redactPdf(file, new Map(pages.map((page) => [page, covers.get(sheets[page].id)!])), options);
      return {
        outputs: [{ name: `${baseName(file.name)}-redacted.pdf`, blob, detail: `${plural(items.length, "area")} deleted` }],
        note:
          pictures.length > pages.length
            ? "This PDF is built in an unusual way, so every page became a picture. That way nothing stays behind. Look through the new file before you share it."
            : `In the new file, ${namePages(pages)} ${pages.length > 1 ? "are pictures" : "is a picture"}. Look through it before you share it.`,
      };
    });
  }

  if (working) {
    return (
      <Panel>
        <JobView runner={runner} title="Your redacted PDF is ready" backLabel="Keep editing" onStartOver={onStartOver} />
      </Panel>
    );
  }
  return (
    <Stage
      stage={stage}
      label={`Redact ${file.name}`}
      title={file.name}
      lost="The boxes you placed will be lost."
      onBackground={() => on.select()}
      actions={
        <>
          <IconButton name="Undo" icon={Undo2} disabled={!state.past.length} onClick={() => setState(undo)} />
          <IconButton name="Redo" icon={Redo2} disabled={!state.future.length} onClick={() => setState(redo)} />
          <Button
            disabled={!items.length}
            onClick={() => {
              setState(settle);
              setAsking(true);
            }}
          >
            Redact PDF
          </Button>
        </>
      }
      bar={
        <div className="flex flex-col-reverse sm:flex-col">
          <ToolButtons tools={TOOLS} tool={tool} onTool={choose} />
          <div className="flex min-h-12 min-w-0 items-center gap-0.5 border-line px-2 max-sm:border-b sm:border-t">
            {selected ? (
              <>
                <p className="mr-auto min-w-0 truncate px-2 text-sm sm:mr-2" title={describe(selected)}>
                  {describe(selected)}
                </p>
                <IconButton name="Delete" icon={Trash2} onClick={remove} />
              </>
            ) : (
              <p className="px-2 text-sm text-muted">
                {tool === "select" && !items.length ? "Cover what should go, or find words to cover them everywhere." : TOOLS.find((one) => one.tool === tool)!.hint}
                {items.length > 0 && <span className="max-sm:hidden"> {plural(items.length, "area")} covered so far.</span>}
              </p>
            )}
          </div>
        </div>
      }
      over={
        finding && (
          <FindBar reader={reader} sheets={sheets} items={NO_ITEMS} removed={NOTHING_REMOVED} {...bar}>
            {bar.found.length > 0 && (
              <div className="flex basis-full gap-2 pt-1">
                <Button variant="secondary" className="flex-1" disabled={!open.includes(bar.found[bar.at])} onClick={() => cover([bar.found[bar.at]])}>
                  Cover this one
                </Button>
                <Button className="flex-1" disabled={!open.length} onClick={() => cover(open)}>
                  {open.length ? `Cover all ${open.length}` : "All covered"}
                </Button>
              </div>
            )}
          </FindBar>
        )
      }
    >
      <JobView runner={runner} title="" backLabel="" />
      {sheets.map((one, index) => (
        <SheetView
          key={one.id}
          sheet={one}
          place={index + 1}
          items={items.filter((item) => item.sheet === one.id)}
          reader={reader}
          zoom={zoom}
          tool={tool === "words" ? "mark" : tool === "area" ? "shape" : "select"}
          looks={LOOKS as unknown as Looks}
          selected={selected?.sheet === one.id ? selected : undefined}
          typing={false}
          hits={hitsOn(one)}
          fonts={0}
          on={on}
        />
      ))}
      <Modal open={asking} onClose={() => setAsking(false)} title="Delete what you covered?">
        {asking && (
          <>
            <p className="text-sm text-pretty text-muted">
              What&apos;s under the black won&apos;t be in the new file, and nobody can bring it back. To make sure of that, {namePages(pages)} {pages.length > 1 ? "become pictures" : "becomes a picture"}. The words there can&apos;t be selected or searched anymore. Your original file stays as it is.
            </p>
            <LossNotice infos={[info]} />
            <LookAgain reader={reader} sheets={sheets} items={items} onCover={cover} />
            <Button size="lg" onClick={save}>
              Redact PDF
            </Button>
          </>
        )}
      </Modal>
    </Stage>
  );
}

/** Looks through the whole PDF for words that are covered in one place and forgotten in another. */
function LookAgain({ reader, sheets, items, onCover }: { reader: Editing; sheets: Sheet[]; items: Item[]; onCover: (spots: Found[]) => void }) {
  const [seen, setSeen] = useState<{ again: Found[]; unclear: number[] }>();
  useEffect(() => {
    let current = true;
    void (async () => {
      const covers = coversOf(items);
      const [again, unclear]: [Found[], number[]] = [[], []];
      for (const [index, { id, page }] of sheets.entries()) {
        const text = await reader.read(page!).catch(() => undefined);
        if (!current) return;
        if (!text || text.unclear) unclear.push(index);
        for (const [first, last] of text ? repeatsOn(text, items) : []) {
          const spot = { ...wordsAt(text!.cells.slice(first, last + 1)), sheet: id, turn: 0 };
          if (!isCovered(spot, covers)) again.push(spot);
        }
      }
      setSeen({ again, unclear });
    })();
    return () => void (current = false);
  }, [reader, sheets, items]);

  if (!seen) return <p className="text-sm text-muted" role="status">Looking for the same words in other places…</p>;
  const { again, unclear } = seen;
  const words = [...new Set(again.map(({ text }) => text))];
  return (
    <>
      {again.length > 0 && (
        <Notice tone="warning">
          Words that you covered are also in {plural(again.length, "other place")}, on {namePages(again.map(({ sheet }) => sheet - 1))}: {words.slice(0, 3).map((word) => `“${word.length > 40 ? `${word.slice(0, 40)}…` : word}”`).join(", ")}
          {words.length > 3 && " and more"}.
          <div className="pt-2">
            <Button variant="secondary" onClick={() => onCover(again)}>
              Cover {again.length > 1 ? "them" : "it"} too
            </Button>
          </div>
        </Notice>
      )}
      {unclear.length > 0 && <Notice>{missedPages(unclear)}</Notice>}
    </>
  );
}

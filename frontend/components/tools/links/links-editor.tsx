"use client";
import { ArrowRight, Bookmark as BookmarkIcon, BookmarkPlus, ChevronDown, ChevronUp, Copy, IndentDecrease, IndentIncrease, Link2, MousePointer2, Pencil, Redo2, Trash2, Undo2 } from "lucide-react";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { digits } from "@/lib/bangla";
import { insert, move, shift, without, type Bookmark } from "@/lib/bookmarks";
import { moved, type Goal, type Item, type LinkItem, type Sheet } from "@/lib/editor";
import { commit, redo, settle, undo } from "@/lib/editing-state";
import { shortName } from "@/lib/form";
import { baseName, plural } from "@/lib/format";
import { readNumber } from "@/lib/pages";
import { addressOf, readable } from "@/lib/links";
import type { Editing } from "@/lib/pdf/editing";
import { saveNavigation } from "@/lib/pdf/navigation";
import { Opening } from "../editor/opening";
import { describe, SheetView, type Actions, type Looks } from "../editor/sheet-view";
import { Stage, useStage } from "../editor/stage";
import { IconButton, ToolButtons, type ToolButton } from "../editor/tool-bar";
import { useDraft } from "../editor/use-draft";
import { isBusyOrDone, JobView, Panel, useJob } from "../job";
import type { OnePdf } from "../single-pdf";

type Props = { pdf: OnePdf; onStartOver: () => void };

/** Changes the links and bookmarks of a PDF, over the whole window. */
export const LinksEditor = (props: Props) => <Opening pdf={props.pdf}>{(reader) => <Edit {...props} reader={reader} />}</Opening>;

type Tool = "select" | "link" | "bookmark";
const TOOLS: ToolButton<Tool>[] = [
  { tool: "select", name: "Select", icon: MousePointer2, hint: "Select a link to move, change or delete it." },
  { tool: "link", name: "Add link", icon: Link2, hint: "Drag a box over the words or picture that should be a link." },
  { tool: "bookmark", name: "Add bookmark", icon: BookmarkPlus },
];
const LOOKS = {} as Looks; // a link has none
const NONE: [] = [];
const wide = () => matchMedia("(min-width: 1024px)").matches; // there's room for the list beside the pages

function Edit({ pdf, onStartOver, reader }: Props & { reader: Editing }) {
  const { file, close } = pdf;
  const runner = useJob();
  const [tool, setTool] = useState<Tool>("select");
  const [listed, setListed] = useState(wide);
  const [aiming, setAiming] = useState<LinkItem>(); // the link whose target is asked for. A new one isn't in the draft yet.
  const [naming, setNaming] = useState<Omit<Bookmark, "level"> & { isNew?: boolean }>();
  const [picked, setPicked] = useState<number>();
  const { state, setState, selected, on: actions, nextId, duplicate, remove } = useDraft({
    first() {
      const { links, bookmarks } = reader.navigation();
      const sheets = reader.sizes.map((size, page): Sheet => ({ id: page + 1, page, turn: 0, size }));
      return { sheets, items: links.map((link, i) => ({ ...link, id: sheets.length + 1 + i })), removed: {}, bookmarks: bookmarks.map(({ dict: _, ...one }, i) => ({ ...one, id: -1 - i })) };
    },
    busy: isBusyOrDone(runner),
    onPlaced: () => setTool("select"),
    onOpen: (item) => setAiming(item as LinkItem),
    onEscape: () => setTool("select"),
    copy: (item) => ({ ...(moved(item, 0, (item as LinkItem).h + 4) as LinkItem), from: undefined }),
  });
  const on = useMemo<Actions>(() => ({ ...actions, add: (item) => setAiming(item as LinkItem) }), [actions]);
  const { sheets } = state.present;
  const items = state.present.items as LinkItem[];
  const bookmarks = state.present.bookmarks!;
  const link = selected as LinkItem | undefined;
  const bookmark = bookmarks.find(({ id }) => id === picked);
  const changed = state.past.length > 0;
  const stage = useStage({ sheets, runner, changed, onClose: close });
  const { sheet, zoom, working, goTo } = stage;
  const isNew = !!aiming && !items.some(({ id }) => id === aiming.id);

  const setBookmarks = (change: (list: Bookmark[]) => Bookmark[] | undefined) =>
    setState((now) => {
      const next = change(now.present.bookmarks!);
      return next ? commit(settle(now), { bookmarks: next }) : now;
    });

  const asked = useRef(0);
  /** Asks for a name, with the largest words on the page as a first idea. */
  async function addBookmark() {
    const page = sheet.page!;
    const ask = ++asked.current;
    const lines = await reader.read(page).then(({ lines }) => lines.filter(({ text }) => /\p{L}/u.test(text)), () => []);
    if (ask !== asked.current) return;
    const largest = lines.toSorted((a, b) => b.look.size - a.look.size)[0];
    setNaming({ id: nextId.current++, title: shortName(largest?.text ?? "") || `Page ${page + 1}`, page, isNew: true });
  }
  function choose(next: Tool) {
    setState(settle);
    if (next === "bookmark") return void addBookmark();
    if (next === "link" && !wide()) setListed(false); // it covers the page on a phone
    setTool(next);
  }
  const save = () => {
    setState(settle);
    void runner.run(async (options) => {
      const { blob } = await saveNavigation(file, { links: items, bookmarks }, options);
      return { outputs: [{ name: `${baseName(file.name)}-linked.pdf`, blob, detail: `${plural(items.length, "link")}, ${plural(bookmarks.length, "bookmark")}` }] };
    });
  };

  if (working) {
    return (
      <Panel>
        <JobView runner={runner} title="Your PDF is ready" backLabel="Keep editing" onStartOver={onStartOver} />
      </Panel>
    );
  }
  return (
    <Stage
      stage={stage}
      label={`Links and bookmarks of ${file.name}`}
      title={file.name}
      lost="Your changes will be lost."
      onBackground={() => on.select()}
      actions={
        <>
          <IconButton name="Undo" icon={Undo2} disabled={!state.past.length} onClick={() => setState(undo)} />
          <IconButton name="Redo" icon={Redo2} disabled={!state.future.length} onClick={() => setState(redo)} />
          <IconButton name="Bookmarks" icon={BookmarkIcon} aria-pressed={listed} onClick={() => setListed(!listed)} />
          <Button onClick={save} disabled={!changed}>
            Save PDF
          </Button>
        </>
      }
      bar={
        <div className="flex flex-col-reverse sm:flex-col">
          <ToolButtons tools={TOOLS} tool={tool} onTool={choose} />
          <div className="flex min-h-12 min-w-0 items-center gap-0.5 border-line px-2 max-sm:border-b sm:border-t">
            {link ? (
              <>
                <p className="mr-auto min-w-0 truncate px-2 text-sm sm:mr-2" title={describe(link)}>
                  {describe(link)}
                </p>
                <Button variant="secondary" className="shrink-0" onClick={() => setAiming(link)}>
                  Change
                </Button>
                {link.goal && "page" in link.goal && <IconButton name="Go to that page" icon={ArrowRight} onClick={() => link.goal && "page" in link.goal && goTo(link.goal.page + 1)} />}
                {link.goal && <IconButton name="Duplicate" icon={Copy} onClick={duplicate} />}
                <IconButton name="Delete" icon={Trash2} onClick={remove} />
              </>
            ) : (
              <p className="px-2 text-sm text-muted">{tool === "select" && !items.length ? "This PDF has no links yet." : TOOLS.find((one) => one.tool === tool)!.hint}</p>
            )}
          </div>
        </div>
      }
      side={
        listed && (
          <nav aria-label="Bookmarks" className="flex w-72 flex-col border-line bg-surface max-lg:absolute max-lg:inset-0 max-lg:z-10 max-lg:w-auto lg:border-r">
            <BookmarkList
              list={bookmarks}
              picked={picked}
              onPick={(one) => {
                setPicked(one.id);
                if (one.page !== undefined) goTo(one.page + 1);
              }}
            />
            {bookmark && (
              <div role="toolbar" aria-label={`Change ${bookmark.title}`} className="flex justify-between border-t border-line p-1">
                <IconButton name="Rename or change the page" icon={Pencil} onClick={() => setNaming(bookmark)} />
                <IconButton name="Move up" icon={ChevronUp} disabled={!move(bookmarks, bookmark.id, -1)} onClick={() => setBookmarks((list) => move(list, bookmark.id, -1))} />
                <IconButton name="Move down" icon={ChevronDown} disabled={!move(bookmarks, bookmark.id, 1)} onClick={() => setBookmarks((list) => move(list, bookmark.id, 1))} />
                <IconButton name="Move out a level" icon={IndentDecrease} disabled={!shift(bookmarks, bookmark.id, -1)} onClick={() => setBookmarks((list) => shift(list, bookmark.id, -1))} />
                <IconButton name="Put under the one above" icon={IndentIncrease} disabled={!shift(bookmarks, bookmark.id, 1)} onClick={() => setBookmarks((list) => shift(list, bookmark.id, 1))} />
                <IconButton name="Delete bookmark" icon={Trash2} onClick={() => setBookmarks((list) => without(list, bookmark.id))} />
              </div>
            )}
            <Button className="m-3 lg:hidden" onClick={() => setListed(false)}>
              Show the pages
            </Button>
          </nav>
        )
      }
    >
      <JobView runner={runner} title="" backLabel="" />
      {sheets.map((one, index) => (
        <SheetView
          key={one.id}
          sheet={one}
          place={index + 1}
          items={[...items, ...(isNew ? [aiming] : [])].filter((item: Item) => item.sheet === one.id)}
          reader={reader}
          zoom={zoom}
          tool={tool === "link" ? "link" : "select"}
          looks={LOOKS}
          selected={link?.sheet === one.id ? link : undefined}
          typing={false}
          hits={NONE}
          fonts={0}
          on={on}
        />
      ))}
      <Modal open={!!aiming} onClose={() => setAiming(undefined)} title={isNew ? "Add link" : "Change link"}>
        {aiming && (
          <GoalForm
            goal={aiming.goal}
            pages={sheets.length}
            other={!isNew && !aiming.goal}
            onSave={(goal) => {
              if (isNew) actions.add({ ...aiming, goal }, "select");
              else on.change({ ...aiming, goal });
              setAiming(undefined);
            }}
          />
        )}
      </Modal>
      <Modal open={!!naming} onClose={() => setNaming(undefined)} title={naming?.isNew ? "Add bookmark" : "Change bookmark"}>
        {naming && (
          <BookmarkForm
            bookmark={naming}
            pages={sheets.length}
            onSave={(title, page) => {
              const { id, isNew } = naming;
              setBookmarks((list) => (isNew ? insert(list, { id, title, page: page! }) : list.map((one) => (one.id === id ? { ...one, title, page } : one))));
              setPicked(id);
              setNaming(undefined);
              if (isNew && wide()) setListed(true);
            }}
          />
        )}
      </Modal>
    </Stage>
  );
}

function BookmarkList({ list, picked, onPick }: { list: Bookmark[]; picked?: number; onPick: (one: Bookmark) => void }) {
  if (!list.length) return <p className="flex-1 p-4 text-sm text-pretty text-muted">No bookmarks yet. Go to a page, then select Add bookmark. Readers show them as a list beside the pages.</p>;
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
      {list.map((one) => (
        <li key={one.id} style={{ paddingLeft: `${Math.min(one.level, 8)}rem` }}>
          <button type="button" aria-pressed={one.id === picked} onClick={() => onPick(one)} className="flex min-h-10 w-full items-center gap-2 rounded-control px-2 py-1.5 text-left text-sm hover:bg-brand-50 aria-pressed:bg-brand-100 aria-pressed:text-brand-700">
            <span className="min-w-0 flex-1 truncate" title={one.title}>
              {one.level > 0 && <span className="sr-only">Level {one.level + 1}: </span>}
              {one.title}
            </span>
            {one.page !== undefined && <span className="text-xs text-muted tabular-nums">p. {one.page + 1}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The page someone typed, counted from 0, or nothing when there's no such page. */
const pageIn = (data: FormData, pages: number) => {
  const page = readNumber(String(data.get("page")));
  return Number.isInteger(page) && page >= 1 && page <= pages ? page - 1 : undefined;
};
const noPage = (pages: number) => (pages === 1 ? "This PDF has only page 1." : `Enter a page from 1 to ${pages}.`);

function GoalForm({ goal, pages, other, onSave }: { goal?: Goal; pages: number; /** It does something that can't be set here. */ other: boolean; onSave: (goal: Goal) => void }) {
  const [toPage, setToPage] = useState(!!goal && "page" in goal);
  const [error, setError] = useState<string>();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (toPage) {
      const page = pageIn(data, pages);
      return page === undefined ? setError(noPage(pages)) : onSave({ page });
    }
    const typed = String(data.get("url"));
    if (goal && "url" in goal && typed.trim() === readable(goal.url)) return onSave(goal); // as it is, even if it's one that can't be made here
    const url = addressOf(typed);
    if (url) onSave({ url });
    else setError(typed.trim() ? "This isn't a web or email address. Try one like example.com." : "Enter where the link goes.");
  }
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      {other && <Notice>This link does something other than opening an address or a page of this PDF. What you choose here replaces that.</Notice>}
      <Select
        label="Opens"
        value={toPage ? "page" : "url"}
        onChange={(event) => {
          setToPage(event.target.value === "page");
          setError(undefined);
        }}
      >
        <option value="url">A web or email address</option>
        <option value="page">A page of this PDF</option>
      </Select>
      {toPage ? (
        <Input key="page" label="Page" name="page" inputMode="numeric" defaultValue={goal && "page" in goal ? digits(goal.page + 1) : ""} error={error} autoComplete="off" autoFocus />
      ) : (
        <Input key="url" label="Address" name="url" inputMode="url" placeholder="example.com" defaultValue={goal && "url" in goal ? readable(goal.url) : ""} error={error} maxLength={2000} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus />
      )}
      <Button type="submit">Save link</Button>
    </form>
  );
}

function BookmarkForm({ bookmark, pages, onSave }: { bookmark: Omit<Bookmark, "level">; pages: number; onSave: (title: string, page?: number) => void }) {
  const [errors, setErrors] = useState<{ title?: string; page?: string }>({});
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = String(data.get("title")).trim();
    const page = pageIn(data, pages);
    // A bookmark that leads somewhere else, or nowhere, can keep doing that.
    const fine = page !== undefined || (bookmark.from !== undefined && bookmark.page === undefined && !data.get("page"));
    if (title && fine) onSave(title, page);
    else setErrors({ title: title ? undefined : "Enter a name.", page: fine ? undefined : noPage(pages) });
  }
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <Input label="Name" name="title" defaultValue={bookmark.title} error={errors.title} maxLength={200} autoComplete="off" autoFocus onFocus={(event) => event.target.select()} />
      <Input label="Page" name="page" inputMode="numeric" defaultValue={bookmark.page === undefined ? "" : digits(bookmark.page + 1)} hint={bookmark.page === undefined ? "This bookmark doesn't lead to a page of this PDF. Leave it empty to keep it that way." : undefined} error={errors.page} autoComplete="off" />
      <Button type="submit">Save bookmark</Button>
    </form>
  );
}

import type { Bodies, Body } from "./body";
import { isOwn, type Draft, type ImageItem, type Item, type TextItem } from "./editor";
import { flowing } from "./spread";

type Shows = Draft["removed"][number];

/** Something of the PDF that was chosen, but isn't changed yet, or an empty text. `shows` are the words it takes out of the page, none for a picture. */
export type Opened = { item: TextItem | ImageItem; shows?: Shows };

/** Everything done so far, one draft for each step that can be undone. */
export type State = {
  past: Draft[];
  present: Draft;
  future: Draft[];
  /** Names the last change. The next one with the same name joins it, so that typing a word is one step. */
  key?: string;
  /** Chosen, but not part of the document until they're changed. */
  pending?: Opened[];
  selected?: number;
  /** Two or more things on one page. Then `selected` is empty, so that nothing works on just one of them. */
  group?: number[];
  typing: boolean;
  /** What's known of the pages, so that text can go on from one to the next. */
  bodies: Bodies;
};

export const start = (present: Draft): State => ({ past: [], present, future: [], typing: false, bodies: new Map() });

const find = ({ pending = [], present }: State, wanted?: number): Item | undefined => pending.find(({ item }) => item.id === wanted)?.item ?? present.items.find(({ id }) => id === wanted);
export const selectedIn = (state: State) => find(state, state.selected);
/** Everything that's chosen, whether that's one thing or more. */
export const chosenIn = (state: State) => (state.group ?? [state.selected]).map((id) => find(state, id)).filter((item) => !!item);

/** What these take out of each page: words, and the numbers of pictures. */
function takenBy(opened: Opened[] = [], { sheets, removed, pictures = {} }: Draft) {
  const taken = { removed: { ...removed }, pictures: { ...pictures } };
  for (const { item, shows = [] } of opened) {
    const page = sheets.find(({ id }) => id === item.sheet)?.page;
    if (typeof page !== "number") continue;
    if (shows.length) taken.removed[page] = [...(taken.removed[page] ?? []), ...shows];
    if (isOwn(item)) taken.pictures[page] = [...(taken.pictures[page] ?? []), item.was.n];
  }
  return taken;
}
/** The words taken out of each page, including those that were only just opened. */
export const removedIn = ({ present, pending }: Pick<State, "present" | "pending">) => takenBy(pending, present).removed;

/** Every change goes through here. When a paragraph gets longer or shorter, that also moves what's below it. */
export function commit(state: State, change: Partial<Draft>, key?: string): State {
  const joins = key !== undefined && key === state.key;
  const present = { ...state.present, ...change };
  return { ...state, past: joins ? state.past : [...state.past, state.present], present: { ...present, items: flowing(state.present, present, state.bodies) }, future: [], key };
}

/** Reads this page and some after it: more at a time the further the text already goes on. */
export async function readOn(reader: { sizes: unknown[]; body: (page: number) => Promise<Body | undefined> }, known: Bodies, page: number): Promise<Bodies> {
  let before = 0;
  while (before < 16 && known.has(page - before - 1)) before++;
  const pages = Array.from({ length: Math.max(1, before) }, (_, i) => page + i).filter((one) => one < reader.sizes.length && !known.has(one));
  return new Map(await Promise.all(pages.map(async (one) => [one, await reader.body(one).catch(() => undefined)] as const)));
}

/** Now that these pages have been read, everything can go where it belongs. That's also so for every step that can be undone. */
export function learn(state: State, read: Bodies): State {
  const bodies = new Map([...state.bodies, ...read]);
  const again = (draft: Draft) => ({ ...draft, items: flowing(draft, draft, bodies, state.bodies) });
  return { ...state, bodies, past: state.past.map(again), present: again(state.present), future: state.future.map(again) };
}

/** Changes one thing or several in one step. */
export function changeItem(state: State, item: Item | Item[], key?: string): State {
  const changed = new Map([item].flat().map((one) => [one.id, one]));
  const isChanged = ({ item }: Opened) => changed.has(item.id);
  const opened = state.pending?.filter(isChanged) ?? [];
  const items = [...state.present.items.map((one) => changed.get(one.id) ?? one), ...opened.map(({ item }) => changed.get(item.id)!)];
  return { ...commit(state, { items, ...takenBy(opened, state.present) }, key), pending: state.pending?.filter((one) => !isChanged(one)) };
}

/** Selects nothing, and drops what was opened but not used. */
export function settle(state: State): State {
  const item = selectedIn(state);
  let next = state;
  if (item?.kind === "text" && !item.text.trim() && !state.pending?.length) {
    const before = state.past.at(-1);
    // An emptied text goes. If it was only just made, so does the step that made it.
    if (!item.line && before && state.key === `text ${item.id}` && !before.items.some(({ id }) => id === item.id)) next = { ...state, present: before, past: state.past.slice(0, -1) };
    else next = commit(state, { items: state.present.items.filter(({ id }) => id !== item.id) }, `text ${item.id}`);
  }
  return { ...next, pending: undefined, selected: undefined, group: undefined, typing: false, key: undefined };
}

/** Selects only this. */
export const select = (state: State, item?: Item): State => ({ ...settle(state), pending: state.pending?.filter((one) => one.item.id === item?.id), selected: item?.id });

/** Selects these. With `more`, what's selected on the same page stays so, and one of those that comes up again is let go. */
export function gather(state: State, found: { item: Item; shows?: Shows }[], more: boolean): State {
  const settled = settle(state);
  const before = more ? chosenIn(state).filter(({ sheet }) => sheet === found[0]?.item.sheet).map(({ id }) => id) : [];
  const now = found.map(({ item }) => item.id);
  const pending = [...(state.pending ?? []), ...(found as Opened[])].filter(({ shows }) => shows);
  const chosen = (now.length === 1 && before.includes(now[0]) ? before.filter((id) => id !== now[0]) : [...new Set([...before, ...now])]).filter((id) => find({ ...settled, pending }, id));
  return { ...settled, pending: pending.filter(({ item }) => chosen.includes(item.id)), ...(chosen.length > 1 ? { group: chosen } : { selected: chosen[0] }) };
}

export function removeSelected(state: State): State {
  const chosen = chosenIn(state);
  if (!chosen.length || state.pending?.some(({ shows }) => !shows)) return settle(state);
  return settle({ ...commit(state, { items: state.present.items.filter((item) => !chosen.includes(item)), ...takenBy(state.pending, state.present) }), selected: undefined });
}

export function undo(state: State): State {
  const now = settle(state);
  if (!now.past.length) return now;
  return { ...now, past: now.past.slice(0, -1), present: now.past.at(-1)!, future: [now.present, ...now.future] };
}

export function redo(state: State): State {
  const now = settle(state);
  if (!now.future.length) return now;
  return { ...now, past: [...now.past, now.present], present: now.future[0], future: now.future.slice(1) };
}

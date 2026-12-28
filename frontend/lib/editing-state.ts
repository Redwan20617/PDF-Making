import { isOwn, type Draft, type ImageItem, type Item, type TextItem } from "./editor";

type Shows = Draft["removed"][number];

/** Everything done so far, one draft for each step that can be undone. */
export type State = {
  past: Draft[];
  present: Draft;
  future: Draft[];
  /** Names the last change. The next one with the same name joins it, so that typing a word is one step. */
  key?: string;
  /** Selected, but not part of the document until it's changed: an empty text, or something of the PDF. `shows` are the words it takes out of the page, none for a picture. */
  pending?: { item: TextItem | ImageItem; shows?: Shows };
  selected?: number;
  typing: boolean;
};

export const start = (present: Draft): State => ({ past: [], present, future: [], typing: false });

export const selectedIn = ({ pending, present, selected }: State): Item | undefined => (pending?.item.id === selected ? pending?.item : present.items.find(({ id }) => id === selected));

/** The words taken out of each page, including a line that's only just been opened. */
export function removedIn({ present, pending }: State): Draft["removed"] {
  const page = present.sheets.find(({ id }) => id === pending?.item.sheet)?.page;
  if (!pending?.shows || page === null || page === undefined) return present.removed;
  return { ...present.removed, [page]: [...(present.removed[page] ?? []), ...pending.shows] };
}

/** The same, and the pictures. One that's only been opened still is where it was. */
function takenIn(state: State): Pick<Draft, "removed" | "pictures"> {
  const { present: { sheets, pictures = {} }, pending } = state;
  const page = sheets.find(({ id }) => id === pending?.item.sheet)?.page;
  return { removed: removedIn(state), pictures: isOwn(pending?.item) && typeof page === "number" ? { ...pictures, [page]: [...(pictures[page] ?? []), pending.item.was.n] } : pictures };
}

export function commit(state: State, change: Partial<Draft>, key?: string): State {
  const joins = key !== undefined && key === state.key;
  return { ...state, past: joins ? state.past : [...state.past, state.present], present: { ...state.present, ...change }, future: [], key };
}

export function changeItem(state: State, item: Item, key?: string): State {
  const { items } = state.present;
  if (state.pending?.item.id !== item.id) return commit(state, { items: items.map((other) => (other.id === item.id ? item : other)) }, key);
  return { ...commit(state, { items: [...items, item], ...takenIn(state) }, key), pending: undefined };
}

/** Selects nothing, and drops what was opened but not used. */
export function settle(state: State): State {
  const item = selectedIn(state);
  let next = state;
  if (item?.kind === "text" && !item.text.trim() && !state.pending) {
    const before = state.past.at(-1);
    // An emptied text goes. If it was only just made, so does the step that made it.
    if (!item.line && before && state.key === `text ${item.id}` && !before.items.some(({ id }) => id === item.id)) next = { ...state, present: before, past: state.past.slice(0, -1) };
    else next = commit(state, { items: state.present.items.filter(({ id }) => id !== item.id) }, `text ${item.id}`);
  }
  return { ...next, pending: undefined, selected: undefined, typing: false, key: undefined };
}

export function removeSelected(state: State): State {
  const item = selectedIn(state);
  if (!item || (state.pending && !state.pending.shows)) return settle(state);
  return { ...commit(state, { items: state.present.items.filter(({ id }) => id !== item.id), ...takenIn(state) }), pending: undefined, selected: undefined, typing: false, key: undefined };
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

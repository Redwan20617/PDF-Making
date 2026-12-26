/** Bookmarks in the order they're listed. Each belongs to the last one before it with a lower level. */
export type Bookmark = { id: number; title: string; level: number; /** Counted from 0. Missing when it leads nowhere, or not to a page of this PDF. */ page?: number; /** Its place in the PDF's own list. */ from?: number };

/** The place after everything that belongs to a bookmark. */
function endOf(list: Bookmark[], at: number) {
  const next = list.findIndex(({ level }, i) => i > at && level <= list[at].level);
  return next < 0 ? list.length : next;
}
/** The bookmark before or after this one that belongs to the same one. */
function neighbor(list: Bookmark[], at: number, by: 1 | -1) {
  const next = by > 0 ? endOf(list, at) : list.findLastIndex(({ level }, i) => i < at && level <= list[at].level);
  return list[next]?.level === list[at].level ? next : undefined;
}

/** Swaps a bookmark, and everything that belongs to it, with the one before or after it. Nothing when there's none. */
export function move(list: Bookmark[], id: number, by: 1 | -1): Bookmark[] | undefined {
  const at = list.findIndex((one) => one.id === id);
  const other = neighbor(list, at, by);
  if (other === undefined) return undefined;
  const [first, second] = [Math.min(at, other), Math.max(at, other)];
  const end = endOf(list, second);
  return [...list.slice(0, first), ...list.slice(second, end), ...list.slice(first, second), ...list.slice(end)];
}

/** Puts a bookmark under the one before it, or takes it out from there. */
export function shift(list: Bookmark[], id: number, by: 1 | -1): Bookmark[] | undefined {
  const at = list.findIndex((one) => one.id === id);
  if (by > 0 ? neighbor(list, at, -1) === undefined : !list[at].level) return undefined;
  const end = endOf(list, at);
  return list.map((one, i) => (i >= at && i < end ? { ...one, level: one.level + by } : one));
}

/** Takes one out. What belonged to it moves up a level. */
export function without(list: Bookmark[], id: number) {
  const at = list.findIndex((one) => one.id === id);
  const end = endOf(list, at);
  return list.flatMap((one, i) => (i === at ? [] : i > at && i < end ? [{ ...one, level: one.level - 1 }] : [one]));
}

/** Puts a new one where its page belongs. */
export function insert(list: Bookmark[], one: Omit<Bookmark, "level"> & { page: number }): Bookmark[] {
  const at = list.findLastIndex(({ page }) => page !== undefined && page <= one.page);
  return list.toSpliced(at + 1, 0, { ...one, level: Math.max(list[at]?.level ?? 0, at >= 0 ? (list[at + 1]?.level ?? 0) : 0) });
}

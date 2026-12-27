/** Where two lists differ: a part of the old one, and the part of the new one that stands in its place. Either can be empty. */
export type Change = { before: [from: number, to: number]; after: [from: number, to: number] };

const SMALL = 1_000_000; // pairs that are quick to compare one by one

/** Finds what changed between two lists of words, such as those of two long documents. */
export function diff(a: string[], b: string[]): Change[] {
  const changes: Change[] = [];
  const queue: [number, number, number, number][] = [[0, a.length, 0, b.length]];
  while (queue.length) {
    let [i, iEnd, j, jEnd] = queue.pop()!;
    while (i < iEnd && j < jEnd && a[i] === b[j]) i++, j++;
    while (i < iEnd && j < jEnd && a[iEnd - 1] === b[jEnd - 1]) iEnd--, jEnd--;
    if (i === iEnd && j === jEnd) continue;
    if (i === iEnd || j === jEnd) changes.push({ before: [i, iEnd], after: [j, jEnd] });
    else {
      const pairs = (iEnd - i) * (jEnd - j) <= SMALL ? closest(a, b, i, iEnd, j, jEnd) : anchors(a, b, i, iEnd, j, jEnd);
      if (!pairs.length) changes.push({ before: [i, iEnd], after: [j, jEnd] });
      else [...pairs, [iEnd, jEnd]].forEach(([x, y], n) => queue.push([n ? pairs[n - 1][0] + 1 : i, x, n ? pairs[n - 1][1] + 1 : j, y]));
    }
  }
  return joined(changes.sort((x, y) => x.after[0] - y.after[0] || x.before[0] - y.before[0]));
}

/** The longest list of words that both have in the same order. */
function closest(a: string[], b: string[], i: number, iEnd: number, j: number, jEnd: number) {
  const wide = jEnd - j + 1;
  const best = new Uint16Array((iEnd - i + 1) * wide); // of the words from here to the end. A small pair of lists never has more than 65535
  for (let x = iEnd - i - 1; x >= 0; x--) for (let y = jEnd - j - 1; y >= 0; y--) best[x * wide + y] = a[i + x] === b[j + y] ? best[(x + 1) * wide + y + 1] + 1 : Math.max(best[(x + 1) * wide + y], best[x * wide + y + 1]);
  const pairs: [number, number][] = [];
  for (let x = 0, y = 0; x < iEnd - i && y < jEnd - j; ) {
    if (a[i + x] === b[j + y]) pairs.push([i + x++, j + y++]);
    else if (best[(x + 1) * wide + y] >= best[x * wide + y + 1]) x++;
    else y++;
  }
  return pairs;
}

/** Three words in a row that each list has only once, in the order in which both have them. */
function anchors(a: string[], b: string[], i: number, iEnd: number, j: number, jEnd: number) {
  const once = (list: string[], from: number, to: number) => {
    const places = new Map<string, number>();
    for (let at = from; at < to - 2; at++) {
      const words = `${list[at]} ${list[at + 1]} ${list[at + 2]}`;
      places.set(words, places.has(words) ? -1 : at);
    }
    return places;
  };
  const there = once(b, j, jEnd);
  const both = [...once(a, i, iEnd)].flatMap(([words, at]): [number, number][] => (at >= 0 && (there.get(words) ?? -1) >= 0 ? [[at, there.get(words)!]] : [])).sort(([x], [y]) => x - y);
  // The longest part of them that's in order in the other list too.
  const ends: number[] = [];
  const before: number[] = [];
  both.forEach(([, y], n) => {
    let [low, high] = [0, ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (both[ends[middle]][1] < y) low = middle + 1;
      else high = middle;
    }
    before[n] = low ? ends[low - 1] : -1;
    ends[low] = n;
  });
  const pairs: [number, number][] = [];
  for (let n = ends.at(-1) ?? -1; n >= 0; n = before[n]) pairs.unshift(both[n]);
  return pairs;
}

/** One or two equal words between two rewritten parts are chance, so the parts are shown as one. */
function joined(changes: Change[]) {
  const result: Change[] = [];
  const size = ({ before, after }: Change) => Math.min(before[1] - before[0], after[1] - after[0]);
  for (const change of changes) {
    const last = result.at(-1);
    const gap = last ? change.after[0] - last.after[1] : 0;
    if (last && (gap === 0 || (gap < 3 && size(last) > gap && size(change) > gap))) {
      last.before[1] = change.before[1];
      last.after[1] = change.after[1];
    } else result.push(change);
  }
  return result;
}

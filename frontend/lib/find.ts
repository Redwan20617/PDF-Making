type Letters = { text: string }[];

/** The same letters whatever their case, width or accents' storage, and without marks that can't be seen. */
const plain = (text: string) => text.normalize("NFKD").toLowerCase().replace(/[\u200b-\u200d\u2060\xad]/g, "").replace(/\s+/g, " ");

/** Finds words in a page's letters. Each result is the first and the last letter it covers. */
export function find(letters: Letters, query: string) {
  const wanted = plain(query).trim();
  if (!wanted) return [];
  let text = "";
  const from: number[] = []; // the letter each character belongs to
  letters.forEach((letter, index) => {
    for (const char of plain(letter.text)) {
      if (char === " " && (!text || text.endsWith(" "))) continue;
      text += char;
      for (let i = 0; i < char.length; i++) from.push(index);
    }
  });
  const found: [first: number, last: number][] = [];
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) found.push([from[at], from[at + wanted.length - 1]]);
  return found;
}

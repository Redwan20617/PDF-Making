// Old Bangla fonts such as SutonnyMJ draw parts of Bangla letters in place of Latin ones, and Bijoy stores those parts in the order they stand
// on the page: "‡`k" shows দেশ. This turns them into real letters, in the order they're spoken. Bijoy has used a few codes for two things over
// the years. Which one is meant shows in the letters around it.

const HASANTA = "\u09cd";
const table = (pairs: string) => new Map(pairs.split(" ").map((pair) => [pair[0], pair.slice(1)]));

/** Whole letters, and joined ones. */
const LETTERS = table("Kক Lখ Mগ Nঘ Oঙ Pচ Qছ Rজ Sঝ Tঞ Uট Vঠ Wড Xঢ Yণ Zত _থ `দ aধ bন cপ dফ eব fভ gম hয iর jল kশ lষ mস nহ o\u09dc p\u09dd q\u09df °ক্ক ±ক্ট ²ক্ষ্ণ ³ক্ত ´ক্ম µক্র ¶ক্ষ ÿক্ষ ·ক্স ¸গু ¹জ্ঞ ºগ্দ »গ্ধ ¼ঙ্ক ½ঙ্গ ¾জ্জ Àজ্ঝ Áজ্ঞ Âঞ্চ Ãঞ্ছ Äঞ্জ Åঞ্ঝ Æট্ট Çড্ড Èণ্ট Éণ্ঠ Êণ্ড Ëত্ত Ìত্থ Íত্ম Îত্র Ïদ্দ Ðণ্ড ×দ্ধ Øদ্ব Ùদ্ম Úন্ঠ Ûন্ড Üন্ধ Ýন্স Þপ্ট ßপ্ত àপ্প áপ্স âব্জ ãব্দ äব্ধ åভ্র æম্ন çম্ফ éল্ক êল্গ ëল্ট ìল্ড íল্প îল্ফ ïশু ðশ্চ ñশ্ছ òষ্ণ óষ্ট ôষ্ঠ õষ্ফ öস্খ ÷স্ট øস্ন ùস্ফ ûহু üহৃ ýহ্ন þহ্ম");
/** The first half of a joined letter. The rest follows. */
const FIRST = table("®ষ্ ¯স্ ”চ্ ˜দ্ ™দ্ šন্ ›ন্ ¤ম্ •ঙ্");
/** What hangs on the letter before it. */
const SECOND = table("ú্প è্ন œ্ন ^্ব Ÿ্ব ¡্ব ¦্ব ‹্ক Œ্ক্র ¢্ভ £্ভ্র ¥্ম §্ম ¨্য ª্র «্র Ö্র ¬্ল \u00ad্ল ø্ল ¿্ত্র");
/** These hang only on a first half. After a whole letter they're quotes and dashes, or letters of their own. */
const REST = table("—্ত Í্ত ‘্তু ’্থ");
/** Vowel signs that stand before their letter. */
const BEFORE = table("wি †ে ‡ে ˆৈ ‰ৈ");
const SIGNS = table("vা xী yু zু “ু –ু æু ~ূ ƒূ ‚ূ „ৃ …ৃ Šৗ");
const MARKS = table("uঁ sং tঃ");
const VOWELS = table("Aঅ Bই Cঈ Dউ Eঊ Fঋ Gএ Hঐ Iও Jঔ");
const OTHERS = table("rৎ 0০ 1১ 2২ 3৩ 4৪ 5৫ 6৬ 7৭ 8৮ 9৯ |। \\॥ $৳ Ñ— Ð– Ò“ Ó” Ô‘ Õ’ t:");
/** Joined letters that no word starts with. There the font of that time shows Bangla too, but a sign from another font is meant, such as 5° or 3 × 4. */
const INSIDE = "×Ð°±²³¼½¾·»•”";

/** The letters that Windows has for the codes 128 to 159. Some apps leave the bare codes in a file. */
const WINDOWS = "€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ";
const plain = (text: string) =>
  text
    .replace(/[\uf020-\uf0ff]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xf000)) // how Word stores symbols
    .replace(/[\x80-\x9f]/g, (char) => WINDOWS[char.charCodeAt(0) - 128])
    .replace(/\u03bc/g, "µ");

/** A letter with everything that belongs to it, and where it came from in the old text. */
export type Part = { text: string; from: number; to: number; /** A sign without a meaning here. */ odd?: boolean };

export function readBijoy(old: string): Part[] {
  const text = plain(old);
  const parts: Part[] = [];
  /** Whether a letter starts here. `begins`: nothing Bangla stands before it. */
  const starts = (at: number, begins = false): boolean => {
    const char = text[at];
    if (begins && INSIDE.includes(char)) return false;
    if (char === "¹" && /\d/.test(text[at - 1])) return false; // a small 1
    if (char === "÷" && /\d\s*$/.test(text.slice(Math.max(0, at - 3), at)) && /^\s*\d/.test(text.slice(at + 1, at + 4))) return false;
    if (char === "”") return /[PQT]/.test(text[at + 1]);
    if (char === "•") return /[KLMNg¶ÿ]/.test(text[at + 1]);
    if (FIRST.has(char)) return REST.has(text[at + 1]) || SECOND.has(text[at + 1]) || starts(at + 1);
    return LETTERS.has(char);
  };

  for (let from = 0, at = 0; from < text.length; from = at) {
    const before = BEFORE.get(text[at]);
    if (before) at++;
    const marks: string[] = [];
    if (before && text[at] === "u") marks.push(MARKS.get(text[at++])!);
    let letter = "";
    let open = false; // it still needs its other half
    if (!before && VOWELS.has(text[at])) letter = VOWELS.get(text[at++])!;
    else if (starts(at, !before && !/[\u0985-\u09df\u200c]$/.test(parts.at(-1)?.text ?? ""))) {
      for (; FIRST.has(text[at]) && starts(at); open = true) letter += FIRST.get(text[at++]);
      const rest = (open && REST.get(text[at])?.slice(1)) || (open && SECOND.has(text[at]) ? undefined : LETTERS.get(text[at]));
      if (rest) [letter, at, open] = [letter + rest, at + 1, false];
    }
    if (!letter) {
      const char = text[from];
      const alone = /[vxyzŠƒ]/.test(char) ? SIGNS.get(char) : /[us]/.test(char) ? MARKS.get(char) : undefined;
      at = from + 1;
      const now = before ?? alone ?? OTHERS.get(char);
      parts.push({ text: now ?? old[from], from, to: at, odd: !now && /[^\0-~\s\u0964\u0965\u0980-\u09ff\u200b-\u200d\u2010-\u2026\u20ac°±²³¹×÷·•¼½¾]/.test(char) });
      continue;
    }

    const vowel = /^[অ-ঔ]$/.test(letter);
    const [, bare, own] = /^(.*?)([ুৃ]?)$/.exec(letter)!; // some codes have a vowel sign in them, such as গু
    letter = bare;
    let sign = own;
    let above = false; // র্ stands above its letter, and after it in the old text
    for (; at < text.length; at++) {
      const char = text[at];
      const ends = !/[^\s.,;:!?)\]|-]/.test(text[at + 1] ?? " ");
      if (SECOND.has(char) && (!vowel || char === "¨") && !(char === "ø" && sign)) {
        letter += open ? SECOND.get(char)!.slice(1) : letter === "র" && char === "¨" ? `\u200d${SECOND.get(char)}` : SECOND.get(char); // র‍্য, which isn't র্য
        open = false;
      } else if (char === "&" && !vowel) {
        letter += open ? "" : HASANTA;
        if (BEFORE.has(text[at + 1]) || starts(at + 1)) letter += "\u200c"; // keeps the two letters apart, as they were
        at++;
        break;
      } else if (SIGNS.has(char)) {
        const next = SIGNS.get(char)!;
        if (sign === next) continue; // typed twice
        if (sign || (vowel && char !== "v") || (before && (before !== "ে" || !/[vŠ]/.test(char)))) break;
        if (char === "æ" && !letter.endsWith("র")) break; // ম্ন
        if (char === "…" && ends && !letter.endsWith("ত")) break; // three dots
        sign = next;
      } else if (char === "©" && !vowel) above = true;
      else if (MARKS.has(char) && !marks.includes(MARKS.get(char)!)) marks.push(MARKS.get(char)!);
      else break;
    }
    if (letter === "অ" && sign === "া") [letter, sign] = ["আ", ""];
    if (before) sign = sign === "া" ? "ো" : sign === "ৗ" ? "ৌ" : before;
    parts.push({ text: `${above ? `র${HASANTA}` : ""}${letter}${sign}${marks.sort().join("")}`, from, to: at });
  }
  return parts;
}

export const fromBijoy = (old: string) => readBijoy(old).map(({ text }) => text).join("");

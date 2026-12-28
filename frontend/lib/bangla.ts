import { BANGLA } from "./site";

// The texts in the code are swapped when the Bangla site is built (scripts/bangla.cjs). These are for what only comes together while it runs.
const WORDS: Record<string, string> = JSON.parse(process.env.BANGLA_WORDS || "{}");

/** For words that are counted and messages of our server. They're in bangla/while-running.json. */
export const inBangla = (text: string) => WORDS[text] ?? text;

/** 12 becomes ১২. */
export const digits = (text: string | number) => (BANGLA ? String(text).replace(/\d/g, (digit) => String.fromCharCode(0x09e6 + Number(digit))) : String(text));

/** For dates and lists. Without one, the browser uses the visitor's own. */
export const LOCALE = BANGLA ? "bn" : undefined;

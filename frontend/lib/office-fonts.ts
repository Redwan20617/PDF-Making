/** Fonts of which ours take the same room. */
const SAME = /^(calibri( light)?|carlito|arial|arimo|helvetica|liberation (sans|serif|mono)|times( new roman)?|tinos|courier( new)?|cousine|symbol|wingdings( [23])?|webdings|noto (sans|serif) bengali|ms gothic|segoe ui (symbol|emoji)|cambria math)$/i;
/** The fonts that look or measure differently here. */
export const replaced = (fonts: Iterable<string>) => [...fonts].filter((font) => !SAME.test(font));

// Letters of the fonts Symbol and Wingdings, which draw signs in place of letters.
const SYMBOL: Record<number, string> = { 0x44: "Δ", 0x46: "Φ", 0x47: "Γ", 0x4c: "Λ", 0x50: "Π", 0x51: "Θ", 0x53: "Σ", 0x57: "Ω", 0x59: "Ψ", 0x61: "α", 0x62: "β", 0x63: "χ", 0x64: "δ", 0x65: "ε", 0x66: "φ", 0x67: "γ", 0x68: "η", 0x69: "ι", 0x6b: "κ", 0x6c: "λ", 0x6d: "μ", 0x6e: "ν", 0x70: "π", 0x71: "θ", 0x72: "ρ", 0x73: "σ", 0x74: "τ", 0x77: "ω", 0x78: "ξ", 0x79: "ψ", 0x7a: "ζ", 0xa3: "≤", 0xa5: "∞", 0xac: "←", 0xad: "↑", 0xae: "→", 0xaf: "↓", 0xb0: "°", 0xb1: "±", 0xb3: "≥", 0xb4: "×", 0xb7: "•", 0xb8: "÷", 0xb9: "≠", 0xba: "≡", 0xbb: "≈", 0xce: "∈", 0xd6: "√", 0xd7: "·", 0xde: "⇒", 0xe5: "∑", 0xf2: "∫" };
const WINGDINGS: Record<number, string> = { 0x28: "☎", 0x2a: "✉", 0x46: "☞", 0x4a: "☺", 0x6c: "●", 0x6d: "○", 0x6e: "■", 0x6f: "□", 0x71: "❑", 0x72: "❒", 0x73: "⬧", 0x74: "⧫", 0x75: "◆", 0x76: "❖", 0x77: "⬥", 0x9e: "·", 0x9f: "•", 0xa1: "○", 0xa7: "▪", 0xa8: "◻", 0xab: "★", 0xd8: "➢", 0xdf: "←", 0xe0: "→", 0xe1: "↑", 0xe2: "↓", 0xe8: "➔", 0xf0: "⇨", 0xfb: "✗", 0xfc: "✓", 0xfd: "☒", 0xfe: "☑" };
export const signOf = (font: string, text: string) =>
  text.replace(/[\u0021-\u00ff\uf020-\uf0ff]/g, (letter) => {
    const code = letter.charCodeAt(0) & 0xff;
    return (/wingdings|webdings/i.test(font) ? WINGDINGS : SYMBOL)[code] ?? (letter.charCodeAt(0) > 0xff ? "•" : letter);
  });
export const isSigns = (font: string | undefined) => /^(symbol|wingdings|webdings)/i.test(font ?? "");

const COMPLEX = "\\u0590-\\u109f\\u200c\\u200d\\ufb1d-\\ufdff\\ufe70-\\ufefc"; // scripts that Office calls complex, and gives a font of their own
/** Splits text where the kind of script changes. */
export const BY_SCRIPT = new RegExp(`(?:[${COMPLEX}]+(?:\\s+(?=[${COMPLEX}]))?)+|[^${COMPLEX}]+`, "g");
const HAS_COMPLEX = new RegExp(`[${COMPLEX}]`);
export const isComplex = (text: string) => HAS_COMPLEX.test(text);

/** How high a row is, in letter heights, in fonts that we don't have. */
const ROWS: [RegExp, number][] = [[/calibri|carlito/i, 1.2207], [/courier|cousine/i, 1.1328], [/cambria|caladea/i, 1.1724], [/georgia/i, 1.1362], [/verdana/i, 1.2153], [/tahoma/i, 1.207], [/segoe/i, 1.3301], [/trebuchet/i, 1.1611], [/aptos/i, 1.2207]];
export const rowOf = (font: string, complex: boolean) => (complex ? 1.2 : (ROWS.find(([known]) => known.test(font))?.[1] ?? 1.1499));
/** The font whose letters are the most like those of another. `used` collects what the file asks for. */
export function standIn(font: string, complex: boolean, used: Set<string>) {
  if (isSigns(font) && !complex) return "Times New Roman"; // its dots are the most alike
  used.add(font);
  return complex && !/sans|nirmala|siliguri|arial|calibri|segoe|tahoma/i.test(font) ? "Noto Serif Bengali" : font; // the most like Nikosh, SolaimanLipi and Vrinda
}

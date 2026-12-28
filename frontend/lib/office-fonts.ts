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

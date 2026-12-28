import { format } from "numfmt";

const BANGLA = /\[\$[^\]]*-0?5[0-9a-f]{6}\]/i; // a format that asks for Bangla digits
export const FILL = "\u0001"; // where a format puts as much space as there is
const COLORS: Record<string, string> = { black: "#000000", white: "#ffffff", red: "#ff0000", green: "#00ff00", blue: "#0000ff", yellow: "#ffff00", magenta: "#ff00ff", cyan: "#00ffff" };
/** A value as its cell shows it. */
export function shown(value: number | string | boolean, code: string, epoch1904: boolean): { text: string; color?: string } {
  if (typeof value === "boolean") return { text: value ? "TRUE" : "FALSE" };
  if (code === "General" || (typeof value === "string" && !code.includes("@") && !code.includes(";"))) return { text: typeof value === "string" ? value : format("General", value) };
  try {
    const text = format(code, value, { epoch1904, fillChar: FILL, dateErrorNumber: false });
    const color = COLORS[/^\s*\[(black|white|red|green|blue|yellow|magenta|cyan)\]/i.exec(code.split(";")[typeof value === "string" ? 3 : value < 0 ? 1 : value === 0 ? 2 : 0] ?? "")?.[1].toLowerCase() ?? ""];
    return { text: BANGLA.test(code) ? text.replace(/\d/g, (digit) => String.fromCharCode(0x9e6 + Number(digit))) : text, color };
  } catch {
    return { text: String(value) };
  }
}

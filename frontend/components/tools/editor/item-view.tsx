import { memo } from "react";
import { apply, arrowHead, isStraight, markLine, NOTE_LINES, NOTE_SHAPE, smooth, turned, turning, type Item, type Point, type Sheet } from "@/lib/editor";
import type { FieldItem } from "@/lib/form";
import { cssFamily, layOut } from "@/lib/type";

const path = (points: Point[]) => `M${points.map((point) => point.join(" ")).join("L")}`;

/** The transform that puts an item where it belongs on the page as it's turned now. */
export function placeOf(item: { turn: number }, sheet: Sheet) {
  const [w, h] = turned(sheet.size, item.turn);
  return { matrix: turning(sheet.turn - item.turn, w, h), width: w, height: h };
}

/** Draws one item. The saved PDF is drawn from the same numbers, by lib/pdf/edit.ts. */
export const ItemView = memo(function ItemView({ item, sheet, clear }: { item: Item; sheet: Sheet; /** Changes when a font has loaded, to draw it again. */ fonts?: number; /** Shows what's under it. */ clear?: boolean }) {
  const { matrix, width } = placeOf(item, sheet);
  return <g transform={`matrix(${matrix})`} opacity={clear ? 0.6 : undefined}>{draw(item, width)}</g>;
});

function draw(item: Item, edge: number) {
  if (item.kind === "text") {
    return layOut(item, edge).rows.flatMap(({ y, runs }, row) =>
      runs.map(({ x, text, size, color, style: { family, bold, italic }, own, letters }, i) =>
        own ? (
          <text
            key={`${row} ${i}`}
            transform={`matrix(${own.stretch} 0 ${-own.slant} 1 ${item.x + x} ${item.y + y})`}
            fontSize={size}
            {...own.css}
            fill={color}
            stroke={own.thick ? color : undefined}
            strokeWidth={(own.thick * size) / own.size}
          >
            {letters.map((letter, n) => (
              <tspan key={n} x={(letter.x - x) / own.stretch} y={letter.drop}>
                {letter.char}
              </tspan>
            ))}
          </text>
        ) : (
          <text key={`${row} ${i}`} x={item.x + x} y={item.y + y} fontSize={size} fontFamily={cssFamily(family)} fontWeight={bold ? 700 : 400} fontStyle={italic ? "italic" : undefined} fill={color} style={{ whiteSpace: "pre" }}>
            {text.trimEnd()}
          </text>
        ),
      ),
    );
  }
  // A picture of the PDF is only here until the page is drawn again. If it went away while it's pressed, the browser would drop the click.
  if (item.kind === "image") return item.url && <image href={item.url} x={item.x} y={item.y} width={item.w} height={item.h} preserveAspectRatio="none" pointerEvents={item.was && "none"} />;
  if (item.kind === "note") {
    return (
      <g transform={`translate(${item.x} ${item.y})`} stroke="#333" strokeLinejoin="round">
        <path d={`${path(NOTE_SHAPE)}Z`} fill={item.color} />
        <path d={NOTE_LINES.map(path).join("")} />
      </g>
    );
  }
  if (item.kind === "mark") {
    if (item.mark === "highlight") return item.boxes.map((box, i) => <rect key={i} x={box.x} y={box.y} width={box.w} height={box.h} fill={item.color} style={{ mixBlendMode: "multiply" }} />);
    return item.boxes.map((box, i) => {
      const { thick, ends } = markLine(item.mark, box);
      return <path key={i} d={path(ends)} stroke={item.color} strokeWidth={thick} />;
    });
  }
  if (item.kind === "field") return <FieldView item={item} />;
  if (item.kind === "link") return <rect x={item.x} y={item.y} width={item.w} height={item.h} strokeWidth={0.75} strokeDasharray="3 2" className={item.goal ? "fill-brand-600/10 stroke-brand-600" : "fill-ink/10 stroke-muted"} />;
  const pen = { stroke: item.color, strokeWidth: item.thick, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  if (item.kind === "ink") {
    const { start, curves } = smooth(item.points);
    return <path {...pen} fill="none" d={`M${start.join(" ")}${curves.map((points) => `C${points.map((point) => point.join(" ")).join(" ")}`).join("") || `L${start.join(" ")}`}`} />;
  }
  const { x, y, w, h, fill = "none" } = item;
  if (isStraight(item)) return <path {...pen} fill="none" d={path([[x, y], [x + w, y + h]]) + (item.shape === "arrow" ? path(arrowHead(item)) : "")} />;
  const look = { stroke: item.thick ? item.color : "none", strokeWidth: item.thick, fill };
  return item.shape === "ellipse" ? <ellipse {...look} cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} /> : <rect {...look} x={x} y={y} width={w} height={h} />;
}

/** An empty field, with its name where the answer goes. */
function FieldView({ item: { type, x, y, w, h, edge, ink, name, look, required } }: { item: FieldItem }) {
  const line = { stroke: ink ?? "var(--color-brand-600)", strokeWidth: ink ? edge : 0.75, strokeDasharray: ink ? undefined : "3 2" };
  const tint = { className: type === "signature" ? "fill-warning-50/80" : "fill-brand-600/10" };
  if (type === "radio") return <ellipse {...line} {...tint} cx={x + w / 2} cy={y + h / 2} rx={Math.max(0, w - edge) / 2} ry={Math.max(0, h - edge) / 2} />;
  const inset = ink ? edge / 2 : 0;
  const box = <rect {...line} {...tint} x={x + inset} y={y + inset} width={Math.max(0, w - inset * 2)} height={Math.max(0, h - inset * 2)} />;
  if (type === "check") return box;
  const size = Math.min(9, h * 0.6);
  const top = look.multiline || type === "list" ? size * 1.3 : h / 2 + size * 0.35;
  return (
    <>
      {box}
      {look.cells && <path stroke={ink ?? "var(--color-brand-600)"} strokeWidth={ink ? edge : 0.5} d={Array.from({ length: look.cells - 1 }, (_, i) => `M${x + (w / look.cells!) * (i + 1)} ${y}v${h}`).join("")} />}
      <svg x={x} y={y} width={w} height={h} overflow="hidden" aria-hidden>
        <text x={3 + inset} y={top} fontSize={size} className={type === "signature" ? "fill-warning-700" : "fill-brand-700"} style={{ whiteSpace: "pre" }}>
          {name}
          {required && " *"}
        </text>
        {type === "dropdown" && <path d={`M${w - 11} ${h / 2 - 1.5}l3 3l3 -3`} fill="none" className="stroke-brand-700" />}
      </svg>
    </>
  );
}

/** From a point on the page as it's seen now to where it was when an item was placed. */
export function backTo(turn: number, sheet: Sheet, point: Point): Point {
  const [w, h] = turned(sheet.size, sheet.turn);
  return apply(turning(turn - sheet.turn, w, h), point);
}

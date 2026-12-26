import { memo } from "react";
import { apply, arrowHead, isStraight, markLine, NOTE_LINES, NOTE_SHAPE, smooth, turned, turning, type Item, type Point, type Sheet } from "@/lib/editor";
import { cssFamily, layOut, styleOf } from "@/lib/type";

const path = (points: Point[]) => `M${points.map((point) => point.join(" ")).join("L")}`;

/** The transform that puts an item where it belongs on the page as it's turned now. */
export function placeOf(item: { turn: number }, sheet: Sheet) {
  const [w, h] = turned(sheet.size, item.turn);
  return { matrix: turning(sheet.turn - item.turn, w, h), width: w, height: h };
}

/** Draws one item. The saved PDF is drawn from the same numbers, by lib/pdf/edit.ts. */
export const ItemView = memo(function ItemView({ item, sheet, hideText }: { item: Item; sheet: Sheet; /** Changes when a font has loaded, to draw it again. */ fonts?: number; /** While its words are being typed in a field on top. */ hideText?: boolean }) {
  const { matrix, width } = placeOf(item, sheet);
  return <g transform={`matrix(${matrix})`}>{hideText ? null : draw(item, width)}</g>;
});

function draw(item: Item, edge: number) {
  if (item.kind === "text") {
    const { rows, size, own } = layOut(item, edge);
    const { bold, italic, family } = styleOf(item);
    if (own) {
      return rows.map(({ x, y, letters }, i) => (
        <text
          key={i}
          transform={`matrix(${own.stretch} 0 ${-own.slant} 1 ${item.x + x} ${item.y + y})`}
          fontSize={size}
          fontFamily={own.font}
          fill={item.color}
          stroke={own.thick ? item.color : undefined}
          strokeWidth={(own.thick * size) / own.size}
        >
          {letters!.map((letter, n) => (
            <tspan key={n} x={letter.x * size} y={(letter.drop ?? 0) * size}>
              {letter.char}
            </tspan>
          ))}
        </text>
      ));
    }
    return rows.map(({ x, y, text }, i) => (
      <text key={i} x={item.x + x} y={item.y + y} fontSize={size} fontFamily={cssFamily(family)} fontWeight={bold ? 700 : 400} fontStyle={italic ? "italic" : undefined} fill={item.color} style={{ whiteSpace: "pre" }}>
        {text.trimEnd()}
      </text>
    ));
  }
  if (item.kind === "image") return <image href={item.url} x={item.x} y={item.y} width={item.w} height={item.h} preserveAspectRatio="none" />;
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

/** From a point on the page as it's seen now to where it was when an item was placed. */
export function backTo(turn: number, sheet: Sheet, point: Point): Point {
  const [w, h] = turned(sheet.size, sheet.turn);
  return apply(turning(turn - sheet.turn, w, h), point);
}

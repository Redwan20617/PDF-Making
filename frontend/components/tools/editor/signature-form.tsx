"use client";
import "@fontsource/caveat/400.css";
import "@fontsource/dancing-script/400.css";
import "@fontsource/galada/400.css";
import "@fontsource/great-vibes/400.css";
import { ImageUp } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Tabs } from "@/components/ui/tabs";
import type { Point } from "@/lib/editor";
import { explain } from "@/lib/pdf/error";
import { drawnSignature, HANDS, photoSignature, strokePath, typedSignature } from "@/lib/signature";
import { Colors } from "./tool-bar";

type Kind = "signature" | "initials";
type Props = {
  kind: Kind;
  /** Made earlier, while this file was open. */
  saved?: string;
  onSaved: () => void;
  onMade: (picture: File) => void;
};
const INKS = [["Black", "#111827"], ["Blue", "#1d3fbb"]];

/** Makes a signature or initials: drawn, typed, or from a picture. Nothing of it is kept after the page is closed. */
export function SignatureForm({ kind, saved, onSaved, onMade }: Props) {
  const [color, setColor] = useState(INKS[0][1]);
  const [error, setError] = useState<string>();
  const make = (picture: Promise<File>) => {
    setError(undefined);
    picture.then(onMade, (problem) => setError(explain(problem, `The ${kind} couldn't be made. Try another way.`)));
  };
  const ink = <Colors label="Ink" value={color} colors={INKS} onChange={(next) => next && setColor(next)} />;
  return (
    <div className="grid gap-4">
      {saved && (
        <button type="button" onClick={onSaved} className="grid justify-items-center gap-2 rounded-control border border-line-strong bg-white p-3 text-sm font-medium text-brand-700 transition-colors duration-150 hover:bg-brand-50">
          <img src={saved} alt="" className="h-14 max-w-full object-contain" />
          Use this again
        </button>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <Tabs
        label={saved ? "Make a new one" : "How to make it"}
        tabs={[
          { name: "Draw", content: <Draw kind={kind} color={color} ink={ink} make={make} /> },
          { name: "Type", content: <TypeName kind={kind} color={color} ink={ink} make={make} /> },
          { name: "Picture", content: <Photo kind={kind} make={make} /> },
        ]}
      />
    </div>
  );
}

type Part = { kind: Kind; color: string; ink: ReactNode; make: (picture: Promise<File>) => void };
const [WIDE, HIGH, THICK] = [400, 160, 3.2];

function Draw({ kind, color, ink, make }: Part) {
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const drawing = useRef<number>(undefined); // the finger or mouse that draws. A palm on the screen is another one
  const at = ({ currentTarget, clientX, clientY }: { currentTarget: SVGSVGElement; clientX: number; clientY: number }): Point => {
    const { left, top, width } = currentTarget.getBoundingClientRect();
    return [((clientX - left) * WIDE) / width, ((clientY - top) * WIDE) / width];
  };
  return (
    <div className="grid gap-4">
      <svg
        viewBox={`0 0 ${WIDE} ${HIGH}`}
        role="img"
        aria-label={`Draw your ${kind} here`}
        className="w-full touch-none rounded-control border border-dashed border-line-strong bg-white"
        fill="none"
        stroke={color}
        strokeWidth={THICK}
        strokeLinecap="round"
        strokeLinejoin="round"
        onPointerDown={(event) => {
          if (drawing.current !== undefined || event.button) return;
          drawing.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
          const point = at(event);
          setStrokes((now) => [...now, [point]]);
        }}
        onPointerMove={(event) => {
          if (drawing.current !== event.pointerId) return;
          const point = at(event);
          setStrokes((now) => [...now.slice(0, -1), [...now.at(-1)!, point]]);
        }}
        onPointerUp={() => (drawing.current = undefined)}
        onPointerCancel={() => (drawing.current = undefined)}
      >
        <path d={`M20 ${HIGH - 35}H${WIDE - 20}`} stroke="var(--color-line)" strokeWidth={1} />
        {strokes.map((stroke, i) => (
          <path key={i} d={strokePath(stroke)} />
        ))}
      </svg>
      <div className="flex flex-wrap items-center gap-2">
        {ink}
        <Button variant="ghost" className="ml-auto" disabled={!strokes.length} onClick={() => setStrokes([])}>
          Clear
        </Button>
        <Button disabled={!strokes.length} onClick={() => make(drawnSignature(strokes, [WIDE, HIGH], THICK, color))}>
          Use {kind}
        </Button>
      </div>
    </div>
  );
}

function TypeName({ kind, color, ink, make }: Part) {
  const [name, setName] = useState("");
  const [hand, setHand] = useState(0);
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) make(typedSignature(name.trim(), HANDS[hand].families, color));
      }}
    >
      <Input label={kind === "initials" ? "Your initials" : "Your name"} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} autoComplete="off" spellCheck={false} />
      <div role="radiogroup" aria-label="Handwriting" className="grid grid-cols-2 gap-2">
        {HANDS.map(({ name: font, families }, i) => (
          <label key={font} className="grid h-16 cursor-pointer place-items-center overflow-hidden rounded-control border border-line-strong bg-white px-2 has-checked:border-brand-600 has-checked:ring-1 has-checked:ring-brand-600 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600">
            <input type="radio" name="hand" aria-label={font} checked={hand === i} onChange={() => setHand(i)} className="sr-only" />
            <span className="max-w-full truncate px-1 text-2xl leading-normal" style={{ fontFamily: families, color }}>
              {name.trim() || (kind === "initials" ? "A.R." : "Your name")}
            </span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {ink}
        <Button type="submit" className="ml-auto" disabled={!name.trim()}>
          Use {kind}
        </Button>
      </div>
    </form>
  );
}

function Photo({ kind, make }: Pick<Part, "kind" | "make">) {
  const [photo, setPhoto] = useState<File>();
  const [clear, setClear] = useState(true);
  const [shown, setShown] = useState<{ file: File; url: string } | { error: string }>();
  useEffect(() => {
    if (!photo) return;
    let current = true;
    let url: string | undefined;
    photoSignature(photo, clear).then(
      (file) => current && setShown({ file, url: (url = URL.createObjectURL(file)) }),
      (problem) => current && setShown({ error: explain(problem, "This picture couldn't be read. Try another one.") }),
    );
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo, clear]);
  const ready = shown && "file" in shown ? shown : undefined;
  return (
    <div className="grid gap-4">
      <label className={`${buttonClass({ variant: "secondary" })} cursor-pointer justify-self-start has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600`}>
        <ImageUp className="size-4" aria-hidden />
        {photo ? "Choose another picture" : "Choose a picture"}
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label={`Picture of your ${kind}`}
          onChange={(event) => {
            const [file] = event.target.files ?? [];
            if (file) setPhoto(file);
            event.target.value = "";
          }}
        />
      </label>
      {!photo && <p className="text-sm text-muted">Sign on white paper and take a photo from close by.</p>}
      {shown && "error" in shown && <Notice tone="error">{shown.error}</Notice>}
      {ready && <img src={ready.url} alt={`Your ${kind}`} className="max-h-32 max-w-full justify-self-center rounded-control border border-line bg-white p-2" />}
      {photo && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={clear} onChange={(event) => setClear(event.target.checked)} className="size-4 accent-brand-600" />
            Take the paper away
          </label>
          <Button disabled={!ready} onClick={() => ready && make(Promise.resolve(ready.file))}>
            Use {kind}
          </Button>
        </div>
      )}
    </div>
  );
}

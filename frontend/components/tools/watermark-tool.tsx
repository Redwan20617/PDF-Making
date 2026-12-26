"use client";
import "@fontsource/noto-sans-bengali/bengali-600.css";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { baseName, plural } from "@/lib/format";
import { formatRanges } from "@/lib/pages";
import { PdfError } from "@/lib/pdf/error";
import type { WatermarkOptions } from "@/lib/pdf/stamp";
import { imageAsPng, textPicture } from "@/lib/picture";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { PagesField, usePageChoice } from "./page-grid";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";
import { StampPreview } from "./stamp-preview";

export const WatermarkTool = () => <SinglePdf>{(pdf) => <Watermark pdf={pdf} />}</SinglePdf>;

export const PLACES: Record<WatermarkOptions["place"], string> = {
  center: "Center", repeat: "Repeated across the page", "top-left": "Top left", "top-center": "Top center", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-center": "Bottom center", "bottom-right": "Bottom right",
};

function Watermark({ pdf }: { pdf: OnePdf }) {
  const { file, info } = pdf;
  const runner = useJob();
  const picker = useRef<HTMLInputElement>(null);
  const choice = usePageChoice(info.pages, formatRanges(Array.from({ length: info.pages }, (_, page) => page)));
  const [type, setType] = useState<"text" | "image">("text");
  const [text, setText] = useState("CONFIDENTIAL");
  const [color, setColor] = useState("#b42318");
  const [image, setImage] = useState<File>();
  const [place, setPlace] = useState<WatermarkOptions["place"]>("center");
  const [size, setSize] = useState(0.75);
  const [angle, setAngle] = useState(45);
  const [opacity, setOpacity] = useState(0.3);

  const ready = type === "text" ? !!text.trim() : !!image;
  const picture = async () => {
    if (type === "text") return (await textPicture(text.trim(), 200, color)).png;
    return imageAsPng(image!).catch(() => {
      throw new PdfError(`${image!.name} is damaged, or isn't really a JPG or PNG.`);
    });
  };
  const stamp = async (target: File, pages: number[], options?: Parameters<Parameters<typeof runner.run>[0]>[0]) => {
    const { addWatermark } = await import("@/lib/pdf/stamp");
    return addWatermark(target, { pages, png: await picture(), place, size, angle, opacity }, options);
  };
  const save = () =>
    runner.run(async (options) => {
      const { blob, pages } = await stamp(file, choice.pages, options);
      return { outputs: [{ name: `${baseName(file.name)}-watermarked.pdf`, blob, detail: plural(pages, "page") }] };
    });

  const view = <JobView runner={runner} title="Your watermarked PDF is ready" backLabel="Change the watermark" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const number = (set: (value: number) => void) => (event: { target: { value: string } }) => set(Number(event.target.value));
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <div className="grid gap-6 md:grid-cols-[1fr_18rem]">
        <div className="grid content-start gap-4 sm:grid-cols-2">
          <Select label="Watermark" value={type} onChange={(event) => setType(event.target.value as typeof type)}>
            <option value="text">Text</option>
            <option value="image">Image or logo</option>
          </Select>
          {type === "text" ? (
            <>
              <Input label="Text" hint="Any language, including Bangla." value={text} onChange={(event) => setText(event.target.value)} maxLength={60} />
              <Input label="Color" type="color" value={color} onChange={(event) => setColor(event.target.value)} />
            </>
          ) : (
            <div className="grid content-start gap-1.5 text-sm">
              <span className="font-medium">Image</span>
              <Button variant="secondary" size="lg" onClick={() => picker.current?.click()}>
                {image ? "Change image" : "Choose image"}
              </Button>
              <span className="truncate text-muted">{image?.name ?? "JPG or PNG. A PNG can have a clear background."}</span>
              <input ref={picker} type="file" hidden accept=".jpg,.jpeg,.png,image/jpeg,image/png" aria-label="Choose image" onChange={(event) => event.target.files?.[0] && setImage(event.target.files[0])} />
            </div>
          )}
          <Select label="Position" value={place} onChange={(event) => setPlace(event.target.value as typeof place)}>
            {Object.entries(PLACES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select label="Size" value={size} onChange={number(setSize)}>
            <option value={0.2}>Small</option>
            <option value={0.45}>Medium</option>
            <option value={0.75}>Large</option>
          </Select>
          <Select label="Direction" value={angle} onChange={number(setAngle)}>
            <option value={45}>Diagonal, upwards</option>
            <option value={-45}>Diagonal, downwards</option>
            <option value={0}>Straight</option>
          </Select>
          <Select label="Strength" value={opacity} onChange={number(setOpacity)}>
            <option value={0.15}>Faint</option>
            <option value={0.3}>Light</option>
            <option value={0.6}>Strong</option>
            <option value={1}>Solid</option>
          </Select>
          <div className="sm:col-span-2">
            <PagesField label="Pages" hint="For example 1-3, 5." choice={choice} />
          </div>
        </div>
        {ready && choice.pages.length > 0 ? (
          <StampPreview
            file={file}
            page={choice.pages[0]}
            version={JSON.stringify([type, text, color, image?.name, image?.size, image?.lastModified, place, size, angle, opacity])}
            stamp={(onePage) => stamp(onePage, [0])}
          />
        ) : (
          <p className="text-sm text-muted">{choice.pages.length ? (type === "text" ? "Type some text to see a preview." : "Choose an image to see a preview.") : "Choose at least one page."}</p>
        )}
      </div>
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">The watermark goes on {plural(choice.pages.length, "page")}.</p>
        <Button size="lg" onClick={save} disabled={!ready || !choice.pages.length}>
          Add watermark
        </Button>
      </ActionBar>
    </Panel>
  );
}

"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { baseName, plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import { PdfError } from "@/lib/pdf/error";
import type { ImagePageOptions } from "@/lib/pdf/from-images";
import { FileList, useFileList, type Kind } from "./file-list";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";

export const IMAGES: Kind<{ width: number; height: number }> = {
  name: "JPG and PNG images",
  accept: ".jpg,.jpeg,.png,image/jpeg,image/png",
  matches: (file) => /^image\/(jpeg|png)$/.test(file.type) || /\.(jpe?g|png)$/i.test(file.name),
  max: LIMITS.images,
  async read(file) {
    const start = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const isJpeg = start[0] === 0xff && start[1] === 0xd8;
    const isPng = start[0] === 0x89 && start[1] === 0x50;
    const picture = isJpeg || isPng ? await createImageBitmap(file).catch(() => undefined) : undefined;
    if (!picture) throw new PdfError("This image is damaged, or isn't really a JPG or PNG.");
    const { width, height } = picture;
    picture.close();
    return { width, height };
  },
  async picture(file) {
    const picture = await createImageBitmap(file, { resizeWidth: 160, resizeQuality: "medium" });
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [picture.width, picture.height];
    canvas.getContext("2d")!.drawImage(picture, 0, 0);
    picture.close();
    return canvas.toDataURL();
  },
};

const MARGINS = [["None", 0], ["Small", 18], ["Large", 48]] as const;

export function ImagesToPdfTool() {
  const list = useFileList(IMAGES);
  const runner = useJob();
  const [size, setSize] = useState<ImagePageOptions["size"]>("a4");
  const [margin, setMargin] = useState(0);
  const { items, broken, ready } = list;

  const convert = () =>
    runner.run(async (options) => {
      const { imagesToPdf } = await import("@/lib/pdf/from-images");
      const { blob, pages } = await imagesToPdf(items.map(({ file }) => file), { size, margin }, options);
      const name = items.length === 1 ? baseName(items[0].file.name) : "images";
      return { outputs: [{ name: `${name}.pdf`, blob, detail: plural(pages, "page") }] };
    });

  const view = (
    <JobView
      runner={runner}
      title="Your PDF is ready"
      backLabel="Change images or layout"
      onStartOver={() => {
        list.clear();
        runner.reset();
      }}
    />
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const content = (
    <FileList list={list} describe={({ width, height }) => `${width} × ${height}`}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Page size" hint="A4 and Letter pages turn sideways for wide images." value={size} onChange={(event) => setSize(event.target.value as typeof size)}>
          <option value="a4">A4</option>
          <option value="letter">US Letter</option>
          <option value="fit">Same as each image</option>
        </Select>
        <Select label="Margin" value={margin} onChange={(event) => setMargin(Number(event.target.value))}>
          {MARGINS.map(([name, points]) => (
            <option key={name} value={points}>
              {name}
            </option>
          ))}
        </Select>
      </div>
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">One image on each page, in this order.</p>
        <Button size="lg" onClick={convert} disabled={!ready}>
          {!ready && !broken ? "Reading images" : `Make PDF from ${plural(items.length, "image")}`}
        </Button>
      </ActionBar>
    </FileList>
  );
  return items.length ? <Panel>{content}</Panel> : content;
}

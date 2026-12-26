"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { compressPdf, type Compressed, type CompressOptions } from "@/lib/compress";
import { baseName, formatBytes } from "@/lib/format";
import { SERVER } from "@/lib/limits";
import { readNumber } from "@/lib/pages";
import { Comparison } from "./comparison";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

type Level = CompressOptions["level"];
const LEVELS: Record<Level, { name: string; hint: string }> = {
  light: { name: "Light", hint: "Pictures stay sharp enough to print." },
  balanced: { name: "Balanced", hint: "Good for email, websites and reading on a screen." },
  strong: { name: "Strong", hint: "The smallest file. Pictures lose visible detail." },
  target: { name: "A size I need", hint: "You get the best quality that fits." },
  custom: { name: "Custom", hint: "Set the detail and quality yourself." },
};
const MB = 1024 ** 2;

export const CompressTool = () => (
  <SinglePdf maxBytes={SERVER.uploadBytes} place="It's uploaded to our server when you press Compress, and deleted as soon as you have the result.">
    {(pdf) => <Compress pdf={pdf} />}
  </SinglePdf>
);

function Compress({ pdf }: { pdf: OnePdf }) {
  const { file } = pdf;
  const runner = useJob();
  const [level, setLevel] = useState<Level>("balanced");
  const [size, setSize] = useState("");
  const [dpi, setDpi] = useState("150");
  const [quality, setQuality] = useState("75");
  const [result, setResult] = useState<Compressed>();

  const target = Math.floor(readNumber(size) * MB);
  const sizeError = !size.trim()
    ? undefined
    : !(target >= 10_000)
      ? "Enter a size in MB, such as 2 or 0.5."
      : target >= file.size
        ? `This PDF is only ${formatBytes(file.size)}. Enter a smaller size.`
        : undefined;
  const number = { dpi: readNumber(dpi), quality: readNumber(quality) };
  const dpiError = Number.isInteger(number.dpi) && number.dpi >= 50 && number.dpi <= 600 ? undefined : "Enter a whole number from 50 to 600.";
  const qualityError = Number.isInteger(number.quality) && number.quality >= 20 && number.quality <= 95 ? undefined : "Enter a whole number from 20 to 95.";
  const valid = level === "target" ? size.trim() && !sizeError : level === "custom" ? !dpiError && !qualityError : true;

  const compress = () =>
    runner.run(async (options) => {
      const chosen: CompressOptions = level === "target" ? { level, target } : level === "custom" ? { level, ...number } : { level };
      const done = await compressPdf(file, chosen, options);
      setResult(done);
      return {
        outputs: [{ name: `${baseName(file.name)}-compressed.pdf`, blob: done.blob, detail: `${Math.round((1 - done.size / done.original) * 100)}% smaller than ${formatBytes(done.original)}` }],
        note: done.reached === false ? `This PDF can't get down to ${formatBytes(target)} and stay readable. This is the smallest version we could make.` : undefined,
      };
    });

  const view = (
    <JobView runner={runner} title="Your smaller PDF is ready" backLabel="Try another setting" onStartOver={pdf.close}>
      {result && <Comparison before={file} after={result.blob} pages={pdf.info.pages} start={result.page ?? 0} />}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  return (
    <Panel>
      <FileBar pdf={pdf} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="How much to compress" hint={LEVELS[level].hint} value={level} onChange={(event) => setLevel(event.target.value as Level)}>
          {Object.entries(LEVELS).map(([key, { name }]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </Select>
        {level === "target" && (
          <Input label="Largest size in MB" hint={`Now ${formatBytes(file.size)}.`} error={sizeError} value={size} onChange={(event) => setSize(event.target.value)} inputMode="decimal" autoComplete="off" placeholder="1" />
        )}
        {level === "custom" && (
          <div className="grid grid-cols-2 gap-4">
            <Input label="Detail (dpi)" hint="Screens need about 100, prints 200 to 300." error={dpiError} value={dpi} onChange={(event) => setDpi(event.target.value)} inputMode="numeric" autoComplete="off" />
            <Input label="Quality (20 to 95)" hint="Below 50, marks start to show." error={qualityError} value={quality} onChange={(event) => setQuality(event.target.value)} inputMode="numeric" autoComplete="off" />
          </div>
        )}
      </div>
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">Uploads your PDF to our server, then deletes it.</p>
        <Button size="lg" onClick={compress} disabled={!valid}>
          Compress PDF
        </Button>
      </ActionBar>
    </Panel>
  );
}

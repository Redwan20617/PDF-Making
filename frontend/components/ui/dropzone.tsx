"use client";
import { FileUp } from "lucide-react";
import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Button } from "./button";

type Props = {
  title: string;
  hint: ReactNode;
  accept: string;
  buttonLabel: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
};

/** Drop area plus file picker. It hands over whatever was chosen; the tool decides what is valid. */
export function Dropzone({ title, hint, accept, buttonLabel, multiple = true, onFiles }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    if (event.dataTransfer.files.length) onFiles([...event.dataTransfer.files]);
  }

  return (
    <div className="drop-shadow-[0_18px_30px_rgb(20_22_43/0.10)]">
      <div
        data-testid="dropzone"
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node) && setOver(false)}
        onDrop={onDrop}
        className={`sheet flex min-h-72 flex-col items-center justify-center gap-4 rounded-card px-6 py-12 text-center transition-colors duration-150 ${over ? "bg-brand-50" : "bg-surface"}`}
      >
        <span className="grid size-14 place-items-center rounded-full bg-brand-50 text-brand-600">
          <FileUp className="size-6" aria-hidden />
        </span>
        <p className="text-xl font-semibold tracking-tight text-balance">{title}</p>
        <Button size="lg" onClick={() => input.current?.click()}>
          {buttonLabel}
        </Button>
        <div className="max-w-sm text-sm text-muted">{hint}</div>
        <input
          ref={input}
          type="file"
          multiple={multiple}
          hidden
          accept={accept}
          aria-label={buttonLabel}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = ""; // so the same file can be picked again
            if (files.length) onFiles(files);
          }}
        />
      </div>
    </div>
  );
}

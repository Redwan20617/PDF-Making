"use client";
import { FileUp } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { buttonClass } from "./button";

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

  function take() {
    const files = [...(input.current!.files ?? [])];
    input.current!.value = ""; // so the same file can be picked again
    if (files.length) onFiles(files);
  }
  // A label opens the picker without any code, so files can be chosen before this has loaded.
  const early = useRef(take);
  useEffect(() => early.current(), []);

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    if (event.dataTransfer.files.length) onFiles([...event.dataTransfer.files]);
  }

  return (
    <div className="drop-shadow-[0_18px_30px_rgb(20_22_43/0.10)]">
      <label
        data-testid="dropzone"
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node) && setOver(false)}
        onDrop={onDrop}
        className={`sheet group flex min-h-72 cursor-pointer flex-col items-center justify-center gap-4 rounded-card px-6 py-12 text-center transition-colors duration-150 ${over ? "bg-brand-50" : "bg-surface"}`}
      >
        <span className="grid size-14 place-items-center rounded-full bg-brand-50 text-brand-600">
          <FileUp className="size-6" aria-hidden />
        </span>
        <span className="text-xl font-semibold tracking-tight text-balance">{title}</span>
        <input ref={input} type="file" multiple={multiple} accept={accept} aria-label={buttonLabel} onChange={take} className="peer sr-only" />
        <span className={`${buttonClass({ size: "lg" })} outline-offset-2 outline-brand-600 group-hover:bg-brand-700 group-active:scale-[0.97] peer-focus-visible:outline-2`}>{buttonLabel}</span>
        <span className="max-w-sm text-sm text-muted">{hint}</span>
      </label>
    </div>
  );
}

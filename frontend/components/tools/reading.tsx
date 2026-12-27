"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Notice } from "@/components/ui/notice";
import { Progress } from "@/components/ui/progress";
import { StatePanel } from "@/components/ui/state-panel";
import type { WorkOptions, WorkProgress } from "@/lib/pdf/document";
import { explain } from "@/lib/pdf/error";
import type { OnePdf } from "./single-pdf";

type Props<T> = { pdf: OnePdf; read: (pdf: OnePdf, work: Required<WorkOptions>) => Promise<T>; /** Said when it fails. */ failed: string; show: (result: T) => ReactNode };

/** Reads something from a PDF as soon as it's open, and shows it. */
export function Reading<T>({ pdf, read, failed, show }: Props<T>) {
  const [result, setResult] = useState<{ value: T }>();
  const [progress, setProgress] = useState<WorkProgress>();
  const [error, setError] = useState<string>();
  const latest = useRef(read);
  const { file, password } = pdf;
  useEffect(() => {
    const work = new AbortController();
    const { signal } = work;
    latest.current({ ...pdf, file, password }, { signal, onProgress: (now) => !signal.aborted && setProgress(now) }).then(
      (value) => !signal.aborted && setResult({ value }),
      (problem) => !signal.aborted && setError(explain(problem, failed)),
    );
    return () => work.abort();
  }, [file, password]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Notice tone="error">{error}</Notice>;
  if (result) return show(result.value);
  if (progress?.steps && progress.steps > 1) {
    return (
      <div className="px-2 py-10 sm:px-10">
        <Progress label={progress.label} value={progress.step} max={progress.steps} />
      </div>
    );
  }
  return <StatePanel state="loading" title={progress?.label ?? "Reading the PDF"} />;
}

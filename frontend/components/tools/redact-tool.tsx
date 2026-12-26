"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { StatePanel } from "@/components/ui/state-panel";
import { Panel } from "./job";
import { SinglePdf, type OnePdf } from "./single-pdf";

const Loading = () => (
  <Panel>
    <StatePanel state="loading" title="Opening the PDF" />
  </Panel>
);
// Large, so it's fetched only when someone opens a file.
const RedactEditor = dynamic(() => import("./redact/redact-editor").then((module) => module.RedactEditor), { ssr: false, loading: Loading });

export const RedactTool = () => <SinglePdf>{(pdf) => <Redact pdf={pdf} />}</SinglePdf>;

/** Starting over opens the same file again, without the boxes. */
function Redact({ pdf }: { pdf: OnePdf }) {
  const [attempt, setAttempt] = useState(0);
  return <RedactEditor key={attempt} pdf={pdf} onStartOver={() => setAttempt(attempt + 1)} />;
}

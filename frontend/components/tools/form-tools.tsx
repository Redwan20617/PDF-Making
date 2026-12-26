"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { StatePanel } from "@/components/ui/state-panel";
import { Panel } from "./job";
import { SinglePdf, type OnePdf } from "./single-pdf";

const Loading = () => (
  <Panel>
    <StatePanel state="loading" title="Opening the form" />
  </Panel>
);
// Large, so it's fetched only when someone opens a file.
const Filler = dynamic(() => import("./forms/filler").then((module) => module.Filler), { ssr: false, loading: Loading });
const Builder = dynamic(() => import("./forms/builder").then((module) => module.Builder), { ssr: false, loading: Loading });

export const FillFormTool = () => <SinglePdf>{(pdf) => <Fill pdf={pdf} />}</SinglePdf>;

/** `finding` looks for the blanks of a flat form right away. */
export const CreateFormTool = ({ finding = false }: { finding?: boolean }) => <SinglePdf>{(pdf) => <Create pdf={pdf} finding={finding} />}</SinglePdf>;

// Starting over opens the same file again, without the changes.
function Fill({ pdf }: { pdf: OnePdf }) {
  const [attempt, setAttempt] = useState(0);
  return <Filler key={attempt} pdf={pdf} onStartOver={() => setAttempt(attempt + 1)} />;
}
function Create({ pdf, finding }: { pdf: OnePdf; finding: boolean }) {
  const [attempt, setAttempt] = useState(0);
  return <Builder key={attempt} pdf={pdf} finding={finding} onStartOver={() => setAttempt(attempt + 1)} />;
}

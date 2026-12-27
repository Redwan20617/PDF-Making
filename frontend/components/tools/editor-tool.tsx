"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { StatePanel } from "@/components/ui/state-panel";
import { Panel } from "./job";
import { SinglePdf, type OnePdf } from "./single-pdf";

const Opening = () => (
  <Panel>
    <StatePanel state="loading" title="Opening the editor" />
  </Panel>
);
// Large, so it's fetched only when someone opens a file.
const Workspace = dynamic(() => import("./editor/workspace").then((module) => module.Workspace), { ssr: false, loading: Opening });

/** `annotating` leaves the page itself alone: everything added is a comment that other PDF readers can show and remove. */
export const EditorTool = ({ annotating = false }: { annotating?: boolean }) => <SinglePdf>{(pdf) => <Editor pdf={pdf} annotating={annotating} />}</SinglePdf>;
export const SignTool = () => <SinglePdf>{(pdf) => <Editor pdf={pdf} annotating={false} signing />}</SinglePdf>;

/** Starting over opens the same file again, without the changes. */
function Editor({ pdf, annotating, signing }: { pdf: OnePdf; annotating: boolean; signing?: boolean }) {
  const [attempt, setAttempt] = useState(0);
  return <Workspace key={attempt} pdf={pdf} annotating={annotating} signing={signing} onStartOver={() => setAttempt(attempt + 1)} />;
}

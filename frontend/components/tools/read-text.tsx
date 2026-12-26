"use client";
import "@fontsource/noto-sans-bengali/bengali-400.css";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";

/** What was read from a document. `read` are the pages of `texts`, counted from 1. */
export type PagesRead = { read: number[]; texts: string[] };

/** Everything that was read, with page numbers when there are several pages. */
export const wholeText = ({ read, texts }: PagesRead) => `${read.length > 1 ? texts.map((text, index) => `— ${read[index]} —\n\n${text}`).join("\n\n") : texts[0]}\n`;

export const CopyText = ({ made }: { made: PagesRead }) => (
  <Button variant="secondary" onClick={() => navigator.clipboard.writeText(wholeText(made)).then(() => toast("Text copied.", "success"), () => toast("Your browser didn't allow copying. Select the text and copy it yourself.", "warning"))}>
    <Copy className="size-4" aria-hidden />
    Copy all text
  </Button>
);

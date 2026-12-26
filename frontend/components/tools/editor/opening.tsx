"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";
import { openForEditing, type Editing } from "@/lib/pdf/editing";
import { explain } from "@/lib/pdf/error";
import { Panel } from "../job";
import type { OnePdf } from "../single-pdf";

/** Reads the file, then hands it to an editor. */
export function Opening({ pdf: { file, thumbnails, close }, forms, everything, children }: { pdf: OnePdf; forms?: boolean; everything?: boolean; children: (reader: Editing) => ReactNode }) {
  const [reader, setReader] = useState<Editing | string>();
  useEffect(() => {
    let current = true;
    const opening = thumbnails?.doc ? openForEditing(file, thumbnails.doc, { forms, everything }) : Promise.reject(new Error("no pages"));
    opening.then((opened) => (current ? setReader(opened) : opened.close()), (error) => current && setReader(explain(error, "The pages of this PDF can't be shown, so it can't be edited here.")));
    return () => {
      current = false;
      void opening.then(({ close }) => close(), () => undefined);
    };
  }, [file, thumbnails, forms, everything]);

  if (typeof reader === "object") return children(reader);
  return (
    <Panel>
      <StatePanel state={reader ? "error" : "loading"} title={reader ?? `Opening ${file.name}`}>
        {reader && (
          <Button variant="secondary" onClick={close}>
            Choose another file
          </Button>
        )}
      </StatePanel>
    </Panel>
  );
}

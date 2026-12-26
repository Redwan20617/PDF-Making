"use client";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import type { Sheet } from "@/lib/editor";
import type { FieldItem } from "@/lib/form";
import { plural } from "@/lib/format";
import { readTemplates, saveTemplates, toTemplate, type Template } from "@/lib/templates";
import { IconButton } from "../editor/tool-bar";

/** Saves the fields to use them on another PDF, and puts saved ones on this one. */
export function Templates({ sheets, items, name: file, onUse }: { sheets: Sheet[]; items: FieldItem[]; name: string; onUse: (template: Template) => void }) {
  const [all, setAll] = useState(readTemplates);
  const [name, setName] = useState(file);
  const save = (next: Template[]) => {
    const kept = saveTemplates(next);
    if (kept) setAll(next);
    else toast("Your browser didn't save the template. It may be full, or in private mode.", "error");
    return kept;
  };
  const wanted = name.trim();
  return (
    <div className="grid gap-5">
      {items.length > 0 && (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (wanted && save([toTemplate(wanted, sheets, items), ...all.filter((one) => one.name !== wanted)])) toast(`Template “${wanted}” is saved in this browser.`, "success");
          }}
        >
          <Input label="Save these fields as a template" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} hint="Only the fields are saved, in this browser. Nothing of the PDF itself is." />
          <Button type="submit" variant="secondary" disabled={!wanted}>
            {all.some((one) => one.name === wanted) ? "Replace template" : "Save template"}
          </Button>
        </form>
      )}
      <section className="grid gap-2">
        <h3 className="text-sm font-medium">Saved templates</h3>
        {all.length === 0 && <p className="text-sm text-muted">None yet. Add fields to a PDF, then save them here to use them on other PDFs with the same layout.</p>}
        <ul className="grid gap-2">
          {all.map((one) => (
            <li key={one.id} className="flex items-center gap-2 rounded-control border border-line py-1.5 pr-1.5 pl-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{one.name}</p>
                <p className="text-xs text-muted">
                  {plural(one.fields.length, "field")}, {plural(one.sizes.length, "page")}
                </p>
              </div>
              <Button variant="secondary" aria-label={`Use ${one.name}`} onClick={() => onUse(one)}>
                Use
              </Button>
              <IconButton name={`Delete ${one.name}`} icon={Trash2} onClick={() => save(all.filter((other) => other !== one))} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

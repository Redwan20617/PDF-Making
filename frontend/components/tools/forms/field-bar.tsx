"use client";
import { Copy, Plus, Settings2, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select, TextArea } from "@/components/ui/field";
import { cleanName, DATE_FORMATS, ticks, type FieldItem } from "@/lib/form";
import { Divider, IconButton, select, toggle } from "../editor/tool-bar";

type Change = Partial<FieldItem>;
type Props = { item: FieldItem; onChange: (change: Change, key?: string) => void; onRename: (name: string) => void; onSettings: () => void; onDuplicate: () => void; onDelete: () => void };

/** The selected field: its name, and what can be done with it. */
export function FieldBar({ item, onChange, onRename, onSettings, onDuplicate, onDelete }: Props) {
  const radio = item.type === "radio";
  const wide = `${toggle} w-auto gap-1.5 px-2.5 text-sm font-medium`;
  return (
    <>
      <Name key={`${item.id} ${item.name}`} label={radio ? "Question" : "Name"} value={item.name} onDone={onRename} />
      {radio && <Name key={`${item.id} choice ${item.choice}`} label="Choice" value={item.choice} fixed={item.own !== undefined} onDone={(choice) => onChange({ choice })} />}
      <Divider />
      {item.type !== "signature" && (
        <button type="button" aria-pressed={item.required} onClick={() => onChange({ required: !item.required })} className={wide}>
          Required
        </button>
      )}
      <button type="button" onClick={onSettings} className={wide}>
        <Settings2 className="size-4.5" aria-hidden />
        Settings
      </button>
      {radio ? (
        <button type="button" onClick={onDuplicate} className={wide}>
          <Plus className="size-4.5" aria-hidden />
          Add choice
        </button>
      ) : (
        <IconButton name="Duplicate" icon={Copy} onClick={onDuplicate} />
      )}
      <IconButton name="Delete" icon={Trash2} onClick={onDelete} />
    </>
  );
}

/** Takes effect when someone's done typing, because half a name may be that of another field. */
function Name({ label, value, fixed, onDone }: { label: string; value: string; fixed?: boolean; onDone: (name: string) => void }) {
  return (
    <label className="flex shrink-0 items-center gap-1.5 pl-1 text-xs text-muted">
      {label}
      <input
        defaultValue={value}
        readOnly={fixed}
        title={fixed ? "This name was set by whoever made the form." : undefined}
        maxLength={60}
        autoComplete="off"
        onBlur={(event) => {
          const name = cleanName(event.target.value);
          if (name && name !== value) onDone(name);
          else event.target.value = value;
        }}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        className={`${select} w-40 read-only:bg-canvas`}
      />
    </label>
  );
}

const SIZES = [0, 7, 8, 9, 10, 11, 12, 14, 16, 18, 24];
const Tick = ({ label, note, ...props }: { label: string; note?: string; checked: boolean; disabled?: boolean; onChange: (event: React.ChangeEvent<HTMLInputElement>) => void }) => (
  <label className="flex min-h-10 items-center gap-3 text-sm font-medium has-disabled:opacity-50">
    <input type="checkbox" className="size-5 shrink-0 accent-brand-600" {...props} />
    <span>
      {label}
      {note && <span className="block font-normal text-muted">{note}</span>}
    </span>
  </label>
);

/** Everything about a field that isn't in the bar. */
export function FieldSettings({ item, onSave }: { item: FieldItem; onSave: (change: Change) => void }) {
  const { type } = item;
  const [now, setNow] = useState(item);
  const [choices, setChoices] = useState(item.options.map(({ label }) => label).join("\n"));
  const set = (change: Change) => setNow({ ...now, ...change });
  const lists = type === "dropdown" || type === "list";
  const written = [...new Set(choices.split("\n").map((line) => line.trim()).filter(Boolean))];
  const missing = lists && !written.length;
  const sizes = SIZES.includes(now.look.size) ? SIZES : [...SIZES, now.look.size].sort((a, b) => a - b);
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (missing) return;
        const { hint, open, most, format, look, edge, ink } = now;
        onSave({
          hint: hint.trim(), open, most, format, edge, ink,
          look: { ...look, cells: look.cells && most && !look.multiline ? most : undefined },
          options: lists ? written.map((label) => item.options.find((one) => one.label === label) ?? { value: label, label }) : item.options,
        });
      }}
    >
      {lists && <TextArea autoFocus label="Choices" hint="One on each line" error={missing ? "Write at least one choice." : undefined} rows={5} value={choices} onChange={(event) => setChoices(event.target.value)} />}
      {type === "dropdown" && <Tick label="Allow other answers" note="People can also type their own." checked={now.open} onChange={(event) => set({ open: event.target.checked })} />}
      {type === "date" && (
        <Select label="How the date is written" value={now.format} onChange={(event) => set({ format: event.target.value })}>
          {[...new Set([...DATE_FORMATS, item.format!])].map((format) => (
            <option key={format}>{format}</option>
          ))}
        </Select>
      )}
      {type === "text" && (
        <>
          <Tick label="Several lines" checked={now.look.multiline} onChange={(event) => set({ look: { ...now.look, multiline: event.target.checked } })} />
          <Input label="Most letters" hint="Leave it empty for no limit." type="number" inputMode="numeric" min={1} max={5000} value={now.most ?? ""} onChange={(event) => set({ most: event.target.valueAsNumber || undefined })} />
          <Tick label="One box for each letter" note="For numbers such as an ID. Needs a number of letters." disabled={!now.most || now.most > 60 || now.look.multiline} checked={!!now.look.cells} onChange={(event) => set({ look: { ...now.look, cells: event.target.checked ? now.most : undefined } })} />
        </>
      )}
      {!ticks(type) && type !== "signature" && (
        <div className="grid grid-cols-2 gap-3">
          <Select label="Letter size" value={now.look.size} onChange={(event) => set({ look: { ...now.look, size: Number(event.target.value) } })}>
            {sizes.map((size) => (
              <option key={size} value={size}>
                {size || "Fits the box"}
              </option>
            ))}
          </Select>
          <Select label="Alignment" value={now.look.align} onChange={(event) => set({ look: { ...now.look, align: event.target.value as "left" } })}>
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </Select>
        </div>
      )}
      <Input label="Help text" hint="Shown when someone points at the field, and read out by screen readers." maxLength={200} value={now.hint} onChange={(event) => set({ hint: event.target.value })} />
      <Tick label="Draw a border" note="Leave it off if the page already has a box or a line there." checked={!!now.ink} onChange={(event) => set(event.target.checked ? { ink: item.ink ?? "#666666", edge: item.edge || 1 } : { ink: undefined })} />
      <Button type="submit">Save settings</Button>
    </form>
  );
}

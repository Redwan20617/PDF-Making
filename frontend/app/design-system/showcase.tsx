"use client";
import { useState, type ReactNode } from "react";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Dropdown } from "@/components/ui/dropdown";
import { Dropzone } from "@/components/ui/dropzone";
import { Input, Select } from "@/components/ui/field";
import { FileRow } from "@/components/ui/file-row";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { PricingCard } from "@/components/ui/pricing-card";
import { Progress } from "@/components/ui/progress";
import { StatePanel } from "@/components/ui/state-panel";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ToolCard } from "@/components/ui/tool-card";
import { plural } from "@/lib/format";
import { PLANS } from "@/lib/plans";
import { TOOLS } from "@/lib/tools";

const COLORS = ["canvas", "surface", "ink", "muted", "line", "line-strong", "brand-50", "brand-100", "brand-600", "brand-700", "brand-900", "accent-50", "accent-600", "success-700", "warning-700", "danger-700"];

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid gap-4 border-t border-line pt-6">
    <h2 className="text-lg">{title}</h2>
    {children}
  </section>
);

export function Showcase() {
  const [open, setOpen] = useState<"modal" | "confirm">();
  const [sample] = useState(() => new File([new Uint8Array(48_000)], "sample.pdf"));
  return (
    <>
      <Group title="Colors">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {COLORS.map((name) => (
            <li key={name} className="grid gap-1 text-sm text-muted">
              <span className="h-12 rounded-control border border-line" style={{ background: `var(--color-${name})` }} />
              {name}
            </li>
          ))}
        </ul>
      </Group>
      <Group title="Buttons and badges">
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => toast("You pressed the primary button.")}>Primary</Button>
          <Button variant="secondary" onClick={() => toast("Saved.", "success")}>Secondary</Button>
          <Button variant="ghost" onClick={() => toast("Check this before you continue.", "warning")}>Ghost</Button>
          <Button variant="danger" onClick={() => toast("That didn't work.", "error")}>Danger</Button>
          <Button disabled>Disabled</Button>
          <StatusBadge live />
          <StatusBadge live={false} />
          <Badge tone="accent">Accent</Badge>
        </div>
        <p className="text-sm text-muted">Each button shows a toast message.</p>
      </Group>
      <Group title="Fields">
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Text" placeholder="Type here" hint="A short hint" />
          <Input label="With an error" defaultValue="1-" error="Enter a range such as 1-3" />
          <Select label="Choice">
            <option>A4</option>
            <option>Letter</option>
          </Select>
        </div>
      </Group>
      <Group title="Navigation">
        <Breadcrumbs crumbs={[{ name: "Tools", href: "/tools" }, { name: "Design system", href: "/design-system" }]} />
        <Dropdown label="Dropdown" panelClassName="w-48">
          <p className="p-3 text-sm">Panel content</p>
        </Dropdown>
        <Tabs label="Example" tabs={["One", "Two"].map((name) => ({ name, content: <p>Panel {name.toLowerCase()}</p> }))} />
      </Group>
      <Group title="Dialogs">
        <div className="flex gap-3">
          <Button variant="secondary" onClick={() => setOpen("modal")}>Open modal</Button>
          <Button variant="secondary" onClick={() => setOpen("confirm")}>Open confirmation</Button>
        </div>
        <Modal open={open === "modal"} onClose={() => setOpen(undefined)} title="Modal">
          <p className="text-sm text-muted">Any content.</p>
        </Modal>
        <ConfirmDialog open={open === "confirm"} onClose={() => setOpen(undefined)} title="Confirm?" confirmLabel="Confirm" onConfirm={() => toast("Confirmed.", "success")}>
          Used before anything that can&apos;t be undone.
        </ConfirmDialog>
      </Group>
      <Group title="Messages and progress">
        <Notice>Information</Notice>
        <Notice tone="success">Success</Notice>
        <Notice tone="warning">Warning</Notice>
        <Notice tone="error">Error</Notice>
        <Progress label="Measured: 3 of 5" value={3} max={5} />
        <Progress label="Not measurable" />
      </Group>
      <Group title="States">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(["empty", "loading", "error", "success"] as const).map((state) => (
            <div key={state} className="rounded-card border border-line bg-surface">
              <StatePanel state={state} title={state[0].toUpperCase() + state.slice(1)} />
            </div>
          ))}
        </div>
      </Group>
      <Group title="Files">
        <Dropzone title="Drop files here" buttonLabel="Choose files" accept="" hint="This one only counts them." onFiles={(files) => toast(`${plural(files.length, "file")} chosen.`)} />
        <ul className="grid gap-2">
          <FileRow id={1} file={sample} detail="4 pages" onRemove={() => toast("Remove pressed.")} />
          <FileRow id={2} file={sample} detail="" error="This PDF is damaged and can't be read." onRemove={() => toast("Remove pressed.")} />
        </ul>
      </Group>
      <Group title="Cards">
        <div className="grid gap-3 sm:grid-cols-2">
          <ToolCard tool={TOOLS.find((tool) => tool.live)!} />
          <ToolCard tool={TOOLS.find((tool) => !tool.live)!} />
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {PLANS.map((plan) => (
            <PricingCard key={plan.name} plan={plan} />
          ))}
        </div>
      </Group>
    </>
  );
}

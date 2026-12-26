import { FileText } from "lucide-react";
import { Badge } from "./ui/badge";

/** A picture of the planned assistant. It has no inputs or buttons, so it can't be mistaken for the real thing. */
export function AiPreview() {
  return (
    <figure className="grid gap-3">
      <div className="overflow-hidden rounded-card border border-line bg-surface shadow-raised">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm">
          <FileText className="size-4 text-brand-600" aria-hidden />
          <span className="min-w-0 flex-1 truncate font-medium">rental-agreement.pdf</span>
          <Badge tone="accent">Design preview</Badge>
        </div>
        <div className="grid gap-4 p-4 text-sm sm:p-6">
          <p className="max-w-[85%] justify-self-end rounded-card rounded-br-sm bg-brand-600 px-4 py-2.5 text-white">How much notice do I need to give before moving out?</p>
          <div className="grid max-w-[90%] gap-3 rounded-card rounded-bl-sm bg-canvas px-4 py-3">
            <p>Two months, and the notice has to be in writing.</p>
            <p className="border-l-2 border-accent-600 pl-3 text-muted">
              “…the tenant shall give the owner two months&apos; written notice…”
              <span className="mt-1 block font-medium text-accent-600">Page 4, clause 9</span>
            </p>
          </div>
        </div>
      </div>
      <figcaption className="text-sm text-muted">An illustration of the planned assistant with an invented document. It isn&apos;t available yet.</figcaption>
    </figure>
  );
}

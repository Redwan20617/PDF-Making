import { FileSearch } from "lucide-react";
import Link from "next/link";
import { Button, buttonClass } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";
import { handOff } from "@/lib/handoff";
import { Panel } from "../job";
import type { OnePdf } from "../single-pdf";

export const AdobeOnly = ({ pdf: { close } }: { pdf: OnePdf }) => (
  <Panel>
    <StatePanel state="empty" title="This form only works in Adobe's own programs">
      <p>It was made in Adobe&apos;s XFA format, which can&apos;t be shown here. Open it in Adobe Acrobat Reader, which is free.</p>
      <Button variant="secondary" onClick={close}>
        Choose another file
      </Button>
    </StatePanel>
  </Panel>
);

export const NoFields = ({ pdf: { file, close } }: { pdf: OnePdf }) => (
  <Panel>
    <StatePanel state="empty" title="This PDF has nothing to fill in yet">
      <p>It may have blanks printed on it, but no fields. We can look for the blanks and turn them into fields, or you can type anywhere on the page in PDF Editor.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Link href="/tools/detect-form-fields" onClick={() => handOff([file])} className={buttonClass()}>
          <FileSearch className="size-4" aria-hidden />
          Find the blanks
        </Link>
        <Link href="/tools/pdf-editor" onClick={() => handOff([file])} className={buttonClass({ variant: "secondary" })}>
          Open in PDF Editor
        </Link>
        <Button variant="ghost" onClick={close}>
          Choose another file
        </Button>
      </div>
    </StatePanel>
  </Panel>
);

import { Notice } from "@/components/ui/notice";
import { LOCALE } from "@/lib/bangla";
import type { PdfInfo } from "@/lib/pdf/document";

/** For the rare file whose pages can't be fully separated. */
export const LEFTOVERS = "This PDF is built in an unusual way, so pictures or fonts from pages you left out may still be stored inside the new file. Don't rely on it to hide private content.";

/** Says what a new file can't keep, before the work starts. */
export function LossNotice({ infos }: { infos: (PdfInfo | undefined)[] }) {
  const losing = [infos.some((info) => info?.hasBookmarks) && "bookmarks", infos.some((info) => info?.hasForm) && "fillable form fields", infos.some((info) => info?.hasFiles) && "attached files"].filter((one) => typeof one === "string");
  if (!losing.length) return null;
  return (
    <Notice tone="warning">
      {infos.length > 1 ? "Some of these files have" : "This PDF has"} {new Intl.ListFormat(LOCALE ?? "en-GB").format(losing)}. The new file won&apos;t keep them.
      {infos.some((info) => info?.hasForm) && " What was filled in stays, as plain text."}
    </Notice>
  );
}

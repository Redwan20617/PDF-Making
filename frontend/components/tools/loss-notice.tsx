import { Notice } from "@/components/ui/notice";
import type { PdfInfo } from "@/lib/pdf/document";

/** For the rare file whose pages can't be fully separated. */
export const LEFTOVERS = "This PDF is built in an unusual way, so pictures or fonts from pages you left out may still be stored inside the new file. Don't rely on it to hide private content.";

/** Says what a new file can't keep, before the work starts. */
export function LossNotice({ infos }: { infos: (PdfInfo | undefined)[] }) {
  const losing = [infos.some((info) => info?.hasBookmarks) && "bookmarks", infos.some((info) => info?.hasForm) && "fillable form fields"].filter(Boolean);
  if (!losing.length) return null;
  return (
    <Notice tone="warning">
      {infos.length > 1 ? "Some of these files have" : "This PDF has"} {losing.join(" and ")}. The new file won&apos;t keep them.
    </Notice>
  );
}

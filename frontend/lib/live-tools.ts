import { formatBytes } from "./format";
import { LIMITS } from "./limits";

export type LiveContent = {
  title: string;
  formats: string;
  limit: string;
  privacy: string;
  steps: string[];
  faqs: { q: string; a: string }[];
  related: string[];
};

const total = formatBytes(LIMITS.totalBytes);
const onePdf = { formats: "PDF", limit: `One PDF, up to ${total}` };
const privacy = "The work happens inside your browser. Your files never leave your device.";

const UPLOADED = { q: "Are my files uploaded anywhere?", a: "No. The work runs in your browser, on your own device. Closing the page clears everything." };
const LOCKED = { q: "Can I use a password-protected PDF?", a: "Not directly. Save a copy without the password first, then use that copy." };
const FREE = { q: "Is it free?", a: "Yes, with no daily limit and no account. The work uses your device rather than our servers." };
const LOST = {
  q: "What isn't carried into the new file?",
  a: "Bookmarks and fillable form fields aren't kept. Pages and links are, except links to pages you left out. Existing digital signatures won't be valid, because the new file is a different document.",
};
const KEPT = {
  q: "Are bookmarks and form fields kept?",
  a: "Yes, as long as you only move or rotate pages. If you delete, copy or add pages, the tool warns you that they'll be left out. Existing digital signatures won't be valid after any change.",
};
const QUALITY = { q: "Does this lower the quality?", a: "No. Pages are moved into the new file as they are. Nothing is redrawn or compressed." };
const GONE = {
  q: "Are the pages I leave out really gone?",
  a: "Yes. The new file is built only from the pages you keep, so the other pages aren't hidden inside it. If a rare file can't be separated fully, the result says so. Your original file isn't changed.",
};

const arrange = (title: string, middle: string, faqs: LiveContent["faqs"], related: string[]): LiveContent => ({
  ...onePdf,
  title,
  privacy,
  steps: ["Drop your PDF on the page or choose it from your device.", middle, "Select Save PDF, then download the new file."],
  faqs: [UPLOADED, ...faqs, KEPT, LOCKED],
  related,
});

const imagesToPdf = (title: string, related: string[]): LiveContent => ({
  title,
  formats: "JPG and PNG, together if you like",
  limit: `Up to ${LIMITS.images} images, ${total} in total`,
  privacy,
  steps: ["Drop your images on the page or choose them from your device.", "Put them in order, then choose a page size and margin.", "Select Make PDF, then download it."],
  faqs: [
    UPLOADED,
    { q: "Does this lower the quality of my photos?", a: "No. Each image goes into the PDF at its full resolution, so the PDF is about as large as the images together." },
    { q: "Will my phone photos be the right way up?", a: "Yes. Phones often save photos sideways with a note saying how to turn them, and this tool follows that note." },
    { q: "Can I use HEIC or WebP images?", a: "Not yet. Save them as JPG or PNG first." },
  ],
  related,
});

const pdfToImages = (name: string, choice: string, related: string[]): LiveContent => ({
  title: `Convert PDF pages to ${name} images, without uploading`,
  formats: "PDF",
  limit: `One PDF up to ${total}, ${LIMITS.imagePages} pages at a time`,
  privacy,
  steps: ["Drop your PDF on the page or choose it from your device.", "Choose the pages and how much detail you need.", "Select Convert, then download one image or all of them as a ZIP."],
  faqs: [
    UPLOADED,
    { q: "Should I choose JPG or PNG?", a: choice },
    { q: "Which level of detail do I need?", a: "Screen suits email and websites. Standard suits most uses. Print makes the largest, sharpest images." },
    { q: "Does this pull out the photos inside a PDF?", a: "No. It saves a picture of each whole page. A tool for extracting the photos themselves is planned." },
    LOCKED,
  ],
  related,
});

/** A tool listed here works. Everything else is shown as "Soon". Its working part is set in app/tools/[slug]/page.tsx. */
export const LIVE: Record<string, LiveContent> = {
  "merge-pdf": {
    title: "Merge PDF files online, without uploading them",
    formats: "PDF",
    limit: `Up to ${LIMITS.mergeFiles} files, ${total} in total`,
    privacy,
    steps: [
      "Add two or more PDFs by dropping them on the page or choosing them from your device.",
      "Drag the files into order, or use the arrow buttons. Remove any you don't need.",
      "Select Merge, then download your new PDF.",
    ],
    faqs: [
      UPLOADED,
      {
        q: "What isn't carried into the merged file?",
        a: "Bookmarks and fillable form fields aren't kept yet. Pages and links are. Existing digital signatures won't be valid in the new file, because it is a different document.",
      },
      { q: "Can I merge a password-protected PDF?", a: "Not directly. Save a copy without the password first, then add that copy." },
      {
        q: "How large can the files be?",
        a: `You can add up to ${LIMITS.mergeFiles} files, ${total} in total. The work happens in your device's memory, so an older phone may manage less.`,
      },
    ],
    related: ["split-pdf", "organize-pdf-pages", "jpg-to-pdf"],
  },
  "split-pdf": {
    ...onePdf,
    title: "Split a PDF into separate files, without uploading it",
    privacy,
    steps: [
      "Drop your PDF on the page or choose it from your device.",
      "Split by page ranges, by a number of pages, or by file size. The previews show which file each page goes to.",
      "Select Split PDF, then download the files one by one or together as a ZIP.",
    ],
    faqs: [
      UPLOADED,
      { q: "How do I save every page as its own PDF?", a: "Choose Number of pages and leave it at 1." },
      { q: "What if one page is larger than the size I choose?", a: "That page gets a file of its own, and the result tells you it's over the size." },
      LOST,
      LOCKED,
    ],
    related: ["extract-pdf-pages", "merge-pdf", "remove-pdf-pages"],
  },
  "extract-pdf-pages": {
    ...onePdf,
    title: "Extract pages from a PDF into a new file",
    privacy,
    steps: ["Drop your PDF on the page or choose it from your device.", "Select the pages you want, or type them, for example 1-3, 5.", "Select Extract, then download the new PDF."],
    faqs: [UPLOADED, GONE, LOST, QUALITY, LOCKED],
    related: ["split-pdf", "remove-pdf-pages", "pdf-to-jpg"],
  },
  "remove-pdf-pages": {
    ...onePdf,
    title: "Remove pages from a PDF, without uploading it",
    privacy,
    steps: ["Drop your PDF on the page or choose it from your device.", "Select the pages you want to remove, or type them, for example 2, 7-9.", "Select Remove, then download the new PDF."],
    faqs: [UPLOADED, GONE, LOST, QUALITY, LOCKED],
    related: ["extract-pdf-pages", "organize-pdf-pages", "split-pdf"],
  },
  "organize-pdf-pages": arrange(
    "Organize PDF pages: move, rotate, copy and delete",
    "Drag pages into order. Select pages to rotate, copy or delete them, or add blank ones.",
    [GONE, QUALITY],
    ["rotate-pdf", "remove-pdf-pages", "merge-pdf"],
  ),
  "reorder-pdf-pages": arrange(
    "Change the page order of a PDF",
    "Drag pages into order, or select them and use the arrow buttons.",
    [QUALITY],
    ["reverse-pdf", "organize-pdf-pages", "merge-pdf"],
  ),
  "rotate-pdf": arrange(
    "Rotate PDF pages and save them that way",
    "Every page starts selected, so one press turns them all. To turn only some, clear the selection and choose them.",
    [{ q: "Will the pages stay rotated in other apps?", a: "Yes. The rotation is saved in the file, so it opens the same way everywhere." }, QUALITY],
    ["organize-pdf-pages", "reorder-pdf-pages", "merge-pdf"],
  ),
  "duplicate-pdf-pages": arrange(
    "Duplicate pages in a PDF",
    "Select the pages you want to repeat and press Duplicate. Each copy appears next to its original.",
    [QUALITY],
    ["insert-blank-pages", "organize-pdf-pages", "merge-pdf"],
  ),
  "insert-blank-pages": arrange(
    "Insert blank pages into a PDF",
    "Select the page before the gap and press Add blank. With nothing selected, the blank page goes at the end.",
    [{ q: "What size is a blank page?", a: "The same size and direction as the page before it." }],
    ["duplicate-pdf-pages", "organize-pdf-pages", "merge-pdf"],
  ),
  "reverse-pdf": arrange(
    "Reverse the page order of a PDF",
    "The pages are already reversed when the file opens. You can still move or rotate any of them.",
    [QUALITY],
    ["reorder-pdf-pages", "organize-pdf-pages", "rotate-pdf"],
  ),
  "jpg-to-pdf": imagesToPdf("Convert JPG images to PDF, without uploading them", ["pdf-to-jpg", "merge-pdf", "organize-pdf-pages"]),
  "png-to-pdf": imagesToPdf("Convert PNG images to PDF, without uploading them", ["pdf-to-png", "merge-pdf", "organize-pdf-pages"]),
  "pdf-to-jpg": pdfToImages("JPG", "JPG for photos and scans, because the files are smaller. PNG for text, drawings and screenshots, because edges stay sharp.", ["pdf-to-png", "jpg-to-pdf", "extract-pdf-pages"]),
  "pdf-to-png": pdfToImages("PNG", "PNG for text, drawings and screenshots, because edges stay sharp. JPG for photos and scans, because the files are smaller.", ["pdf-to-jpg", "png-to-pdf", "extract-pdf-pages"]),
};

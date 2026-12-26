import {
  Accessibility, ArrowDownUp, BadgeCheck, BookOpenCheck, Bot, Braces, Combine, Contrast, Copy, Crop, Droplets,
  FileCheck, FileCode, FileDiff, FileImage, FileInput, FilePen, FilePlus, FileSearch, FileSpreadsheet, FileText,
  FileType, FileX, Files, FormInput, Gauge, Globe, GraduationCap, Hash, Highlighter, Image, Images, Info, Languages,
  Layers, LayoutGrid, Link as LinkIcon, ListChecks, Lock, LockOpen, MessagesSquare, Minimize2, PanelTop, Paperclip,
  PenLine, Presentation, Repeat, RotateCw, Scaling, ScanSearch, ScanText, Scissors, ShieldCheck, Signature, SquareDashed,
  Stamp, Table, Tablet, Trash2, Type, UserPen, Wrench, type LucideIcon,
} from "lucide-react";
import { MERGE_LIMITS } from "./limits";
import { formatBytes } from "./format";

export type Category = { slug: string; name: string; description: string; icon: LucideIcon };

export type Tool = {
  slug: string;
  name: string;
  description: string;
  category: string;
  icon: LucideIcon;
  /** Present only when the tool really works. Everything else is shown as "Soon". */
  live?: {
    title: string;
    formats: string;
    limit: string;
    privacy: string;
    steps: string[];
    faqs: { q: string; a: string }[];
    related: string[];
  };
};

export const CATEGORIES: Category[] = [
  { slug: "organize-pdf", name: "Organize PDF", description: "Combine, split and rearrange pages.", icon: LayoutGrid },
  { slug: "optimize-pdf", name: "Optimize PDF", description: "Make files smaller, cleaner and easier to share.", icon: Gauge },
  { slug: "convert-pdf", name: "Convert PDF", description: "Move between PDF, Office, images and text.", icon: Repeat },
  { slug: "edit-pdf", name: "Edit PDF", description: "Add text, images, notes and page details.", icon: FilePen },
  { slug: "pdf-security", name: "PDF Security", description: "Lock, unlock and permanently remove content.", icon: ShieldCheck },
  { slug: "ocr-and-extraction", name: "OCR & Extraction", description: "Get text, tables and images out of documents.", icon: ScanText },
  { slug: "ai-pdf-tools", name: "AI PDF Tools", description: "Ask questions, summarize and translate documents.", icon: Bot },
  { slug: "pdf-forms", name: "PDF Forms", description: "Build fillable forms and complete them.", icon: FormInput },
  { slug: "digital-signatures", name: "Digital Signatures", description: "Sign documents and ask others to sign.", icon: Signature },
  { slug: "document-tools", name: "Document Tools", description: "Inspect and check what is inside a PDF.", icon: Info },
];

const planned = (category: string, tools: [slug: string, name: string, description: string, icon: LucideIcon][]): Tool[] =>
  tools.map(([slug, name, description, icon]) => ({ slug, name, description, icon, category }));

export const TOOLS: Tool[] = [
  {
    slug: "merge-pdf",
    name: "Merge PDF",
    description: "Combine several PDFs into one file, in the order you choose.",
    category: "organize-pdf",
    icon: Combine,
    live: {
      title: "Merge PDF files online, without uploading them",
      formats: "PDF",
      limit: `Up to ${MERGE_LIMITS.files} files, ${formatBytes(MERGE_LIMITS.totalBytes)} in total`,
      privacy: "Your files are merged inside your browser and never leave your device.",
      steps: [
        "Add two or more PDFs by dropping them on the page or choosing them from your device.",
        "Drag the files into order, or use the arrow buttons. Remove any you don't need.",
        "Select Merge, then download your new PDF.",
      ],
      faqs: [
        {
          q: "Are my files uploaded anywhere?",
          a: "No. The merge runs in your browser, on your own device. Closing the page clears everything.",
        },
        {
          q: "What isn't carried into the merged file?",
          a: "Bookmarks and fillable form fields aren't kept yet. Pages and links are. Existing digital signatures won't be valid in the new file, because it is a different document.",
        },
        {
          q: "Can I merge a password-protected PDF?",
          a: "Not directly. Save a copy without the password first, then add that copy.",
        },
        {
          q: "How large can the files be?",
          a: `You can add up to ${MERGE_LIMITS.files} files, ${formatBytes(MERGE_LIMITS.totalBytes)} in total. The work happens in your device's memory, so an older phone may manage less.`,
        },
      ],
      related: ["split-pdf", "organize-pdf-pages", "compress-pdf", "add-page-numbers"],
    },
  },
  ...planned("organize-pdf", [
    ["split-pdf", "Split PDF", "Split by page range, by file size, or into single pages.", Scissors],
    ["organize-pdf-pages", "Organize Pages", "Arrange, rotate, copy and delete pages from thumbnails.", LayoutGrid],
    ["extract-pdf-pages", "Extract Pages", "Save only the specific pages you select as a new PDF.", FileInput],
    ["remove-pdf-pages", "Remove Pages", "Delete pages you don't need.", Trash2],
    ["reorder-pdf-pages", "Reorder Pages", "Drag pages into a new order.", ArrowDownUp],
    ["rotate-pdf", "Rotate PDF", "Turn all pages, or just some, the right way up.", RotateCw],
    ["duplicate-pdf-pages", "Duplicate Pages", "Repeat selected pages in the same file.", Copy],
    ["insert-blank-pages", "Insert Blank Pages", "Add empty pages wherever you need them.", FilePlus],
    ["add-pages-to-pdf", "Add Pages from Another PDF", "Insert pages from one PDF into another.", Files],
    ["reverse-pdf", "Reverse Page Order", "Put the last page first.", Repeat],
  ]),
  ...planned("optimize-pdf", [
    ["compress-pdf", "Compress PDF", "Reduce file size and see what it does to quality.", Minimize2],
    ["repair-pdf", "Repair PDF", "Recover what can be read from a damaged file.", Wrench],
    ["optimize-pdf-for-web", "Optimize for Web", "Linearize a PDF so it opens faster online.", Globe],
    ["flatten-pdf", "Flatten PDF", "Turn form fields and notes into fixed page content.", Layers],
    ["remove-pdf-metadata", "Remove Metadata", "Clear author, title and other hidden details.", FileX],
    ["grayscale-pdf", "Grayscale PDF", "Convert color pages to black and white.", Contrast],
    ["remove-pdf-attachments", "Remove Attachments", "Strip files embedded inside a PDF.", Paperclip],
  ]),
  ...planned("convert-pdf", [
    ["pdf-to-word", "PDF to Word", "Turn a PDF into an editable Word document.", FileText],
    ["pdf-to-excel", "PDF to Excel", "Move tables from a PDF into a spreadsheet.", FileSpreadsheet],
    ["pdf-to-powerpoint", "PDF to PowerPoint", "Turn pages into editable slides.", Presentation],
    ["pdf-to-jpg", "PDF to JPG", "Save each page as a JPG image.", FileImage],
    ["pdf-to-png", "PDF to PNG", "Save each page as a PNG image.", Image],
    ["pdf-to-text", "PDF to Text", "Extract page content as plain text (TXT).", Type],
    ["pdf-to-html", "PDF to HTML", "Turn a PDF into a web page.", FileCode],
    ["pdf-to-markdown", "PDF to Markdown", "Keep headings, lists, tables and links as Markdown.", Hash],
    ["pdf-to-epub", "PDF to EPUB", "Read a PDF comfortably on an e-reader.", Tablet],
    ["pdf-to-csv", "PDF to CSV", "Export tables as CSV.", Table],
    ["pdf-to-json", "PDF to JSON", "Export document structure as JSON.", Braces],
    ["pdf-to-pdfa", "PDF to PDF/A", "Convert to the long-term archive format.", FileCheck],
    ["word-to-pdf", "Word to PDF", "Convert DOC and DOCX files.", FileText],
    ["excel-to-pdf", "Excel to PDF", "Convert XLS and XLSX files.", FileSpreadsheet],
    ["powerpoint-to-pdf", "PowerPoint to PDF", "Convert PPT and PPTX files.", Presentation],
    ["jpg-to-pdf", "JPG to PDF", "Combine one or more JPG images into a PDF.", Images],
    ["png-to-pdf", "PNG to PDF", "Combine one or more PNG images into a PDF.", Images],
    ["html-to-pdf", "HTML to PDF", "Save a web page as a PDF.", FileCode],
    ["text-to-pdf", "Text to PDF", "Turn a TXT file into a PDF.", FileType],
    ["markdown-to-pdf", "Markdown to PDF", "Turn a Markdown file into a formatted PDF.", Hash],
  ]),
  ...planned("edit-pdf", [
    ["pdf-editor", "PDF Editor", "Edit PDF pages: add text, images, shapes and more.", FilePen],
    ["annotate-pdf", "Annotate PDF", "Highlight, comment and draw on pages.", Highlighter],
    ["watermark-pdf", "Watermark PDF", "Place text or an image across pages.", Droplets],
    ["add-page-numbers", "Add Page Numbers", "Number pages in the position and style you choose.", Hash],
    ["pdf-header-footer", "Header & Footer", "Add repeating text to the top or bottom of pages.", PanelTop],
    ["crop-pdf", "Crop PDF", "Trim margins or keep one area of the page.", Crop],
    ["stamp-pdf", "Stamp PDF", "Mark pages as approved, draft or confidential.", Stamp],
    ["pdf-links-and-bookmarks", "Links & Bookmarks", "Add clickable links and a table of bookmarks.", LinkIcon],
    ["attach-files-to-pdf", "Attach Files", "Embed other files inside a PDF.", Paperclip],
  ]),
  ...planned("pdf-security", [
    ["protect-pdf", "Protect PDF", "Encrypt a PDF with a password.", Lock],
    ["unlock-pdf", "Unlock PDF", "Decrypt a PDF when you know its password.", LockOpen],
    ["redact-pdf", "Redact PDF", "Permanently remove sensitive content, not just cover it.", SquareDashed],
    ["pdf-permissions", "Inspect Permissions", "See what a PDF allows: printing, copying, editing.", ShieldCheck],
    ["validate-pdf-signatures", "Validate Signatures", "Check cryptographic signatures inside a PDF.", BadgeCheck],
  ]),
  ...planned("ocr-and-extraction", [
    ["ocr-pdf", "OCR PDF", "Make scanned pages searchable and selectable.", ScanText],
    ["bangla-ocr", "Bangla OCR", "Read printed Bangla from scans and photos.", Languages],
    ["image-to-text", "Image to Text", "Copy the text out of a photo or screenshot.", ScanSearch],
    ["scanned-pdf-to-word", "Scanned PDF to Word", "Turn a scan into an editable document.", FileText],
    ["scanned-pdf-to-excel", "Scanned PDF to Excel", "Turn scanned tables into a spreadsheet.", FileSpreadsheet],
    ["extract-pdf-tables", "Extract Tables", "Pull every table out of a PDF.", Table],
    ["extract-pdf-images", "Extract Images", "Save the pictures inside a PDF.", Images],
    ["extract-pdf-links", "Extract Links", "List every link in a document.", LinkIcon],
  ]),
  ...planned("ai-pdf-tools", [
    ["chat-with-pdf", "Chat with PDF", "Ask questions and get answers with page references.", MessagesSquare],
    ["summarize-pdf", "Summarize PDF", "Get a short version of a long document.", ListChecks],
    ["translate-pdf", "Translate PDF", "Translate between English, Bangla and more.", Languages],
    ["extract-pdf-data", "Extract Data", "Collect names, dates, amounts and your own structured fields.", FileSearch],
    ["compare-pdf", "Compare Documents", "See what changed between two versions.", FileDiff],
    ["pdf-question-generator", "Question Generator", "Make quizzes, flashcards and study notes.", GraduationCap],
    ["explain-pdf", "Explain PDF", "Turn difficult text into simple English or Bangla.", BookOpenCheck],
  ]),
  ...planned("pdf-forms", [
    ["create-pdf-form", "Create Fillable PDF", "Add text fields, checkboxes, dropdowns and dates.", FormInput],
    ["fill-pdf-form", "Fill PDF Form", "Complete a form and save it.", PenLine],
    ["detect-form-fields", "Detect Form Fields", "Find the blanks in a flat form automatically.", ScanSearch],
  ]),
  ...planned("digital-signatures", [
    ["sign-pdf", "Sign PDF", "Draw, type or upload your signature and initials.", Signature],
    ["request-signatures", "Request Signatures", "Send a document to others and track who has signed.", UserPen],
  ]),
  ...planned("document-tools", [
    ["pdf-metadata-viewer", "Metadata Viewer", "See page count, file information and hidden metadata.", Info],
    ["change-pdf-page-size", "Change Page Size", "Resize pages to A4, Letter or your own size.", Scaling],
    ["pdf-accessibility-checker", "Accessibility Checker", "Find what makes a PDF hard to use with a screen reader.", Accessibility],
    ["validate-pdfa", "Validate PDF/A", "Check whether a file meets the archive standard.", FileCheck],
    ["detect-page-orientation", "Detect Page Orientation", "Find sideways and upside-down pages.", RotateCw],
    ["pdf-attachment-viewer", "Attachment Viewer", "See and save files embedded in a PDF.", Paperclip],
    ["pdf-font-inspector", "Font Inspector", "See which fonts a PDF uses and whether they're embedded.", Type],
  ]),
];

export const POPULAR = ["merge-pdf", "compress-pdf", "pdf-to-word", "pdf-to-excel", "pdf-to-jpg", "pdf-editor", "sign-pdf", "ocr-pdf"];

export const toolBySlug = (slug: string) => TOOLS.find((tool) => tool.slug === slug);
export const categoryBySlug = (slug: string) => CATEGORIES.find((category) => category.slug === slug);
export const toolsIn = (category: string) => TOOLS.filter((tool) => tool.category === category);

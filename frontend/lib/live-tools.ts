import { formatBytes } from "./format";
import { LIMITS, SERVER } from "./limits";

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
const MIXED = `Up to ${LIMITS.mergeFiles} files, ${total} in total`;
const onePdf = { formats: "PDF", limit: `One PDF, up to ${total}` };
const privacy = "The work happens inside your browser. Your files never leave your device.";

const UPLOADED = { q: "Are my files uploaded anywhere?", a: "No. The work runs in your browser, on your own device. Closing the page clears everything." };
const LOCKED = { q: "Can I use a password-protected PDF?", a: "Not directly. Open it in Unlock PDF first, with its password, then use the new file here." };
const FREE = { q: "Is it free?", a: "Yes, with no daily limit and no account. The work uses your device rather than our servers." };
const LOST = {
  q: "What isn't carried into the new file?",
  a: "Bookmarks, fillable form fields and attached files aren't kept. What was filled in stays, as plain text. Pages and links are kept, except links to pages you left out. Existing digital signatures won't be valid, because the new file is a different document.",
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

const SAME = {
  q: "Does anything else in the file change?",
  a: "No. Text, links, bookmarks and form fields stay as they were. Existing digital signatures won't be valid after any change.",
};
const CHOOSE = "Drop your PDF on the page or choose it from your device.";

const office = (name: string, files: string, title: string, middle: string, faqs: LiveContent["faqs"], related: string[]): LiveContent => ({
  title,
  formats: files,
  limit: `Up to ${SERVER.officeFiles} files, ${formatBytes(SERVER.uploadBytes)} each and ${total} in total`,
  privacy: "This tool uploads your files to our server. They're deleted as soon as you have the result.",
  steps: [`Drop your ${name} files on the page or choose them from your device.`, middle, "Select Convert, look at the result, then download it. Several PDFs come together as a ZIP."],
  faqs: [
    {
      q: "What happens to my files on the server?",
      a: `A program turns each one into a PDF. The upload is deleted when the work ends, and the PDF as soon as your browser has it. If you leave early, both are deleted about ${SERVER.keepMinutes} minutes later. File names are never sent.`,
    },
    {
      q: `Will the PDF look the same as in ${name}?`,
      a: `Usually very close. Text, tables, pictures, charts and links are kept. The work is done by LibreOffice, not by Microsoft ${name}, so some effects can look a little different. If your file uses a font that we don't have, the result says which one.`,
    },
    ...faqs,
    {
      q: "Does Bangla text come out right?",
      a: "Yes, if it was typed in Unicode, for example with Avro. Conjuncts and vowel signs join as they should. Old fonts such as SutonnyMJ, typed with Bijoy, come out as wrong letters. The result warns you when it finds one.",
    },
    { q: "Can I use a password-protected file?", a: `Not directly. Open it in ${name}, remove the password, save it, then use the new file here.` },
    { q: "Are macros run?", a: "No. They're ignored, and the document can't fetch anything from the internet while it's converted." },
  ],
  related,
});

/** Shown only when the site knows where our server is. */
const toOffice = (name: string, title: string, step: string, faqs: LiveContent["faqs"], related: string[]): LiveContent => ({
  title,
  formats: "PDF",
  limit: `Up to ${SERVER.officeFiles} PDFs, ${formatBytes(SERVER.uploadBytes)} each and ${total} in total. ${SERVER.convertPages} pages at a time`,
  privacy: "This tool uploads your PDF to our server. It's deleted as soon as you have the result.",
  steps: ["Drop your PDF on the page or choose it from your device. You can add several.", step, `Select Convert, check the result against your PDF, then download the ${name} file.`],
  faqs: [
    ...faqs,
    {
      q: "Can it convert a scan?",
      a:
        name === "PowerPoint"
          ? "Not directly. A scan is a picture of a page, with no text in it. Open it in OCR PDF first and use the new file here. Then check the result closely: spaces, tables and columns of a scan often need repair."
          : `Use Scanned PDF to ${name} for that. A scan is a picture of a page, with no text in it, so the words have to be read first.`,
    },
    {
      q: "Does Bangla text come out right?",
      a: `Yes, when the PDF stores it as Unicode. Many PDFs keep only the shapes of the letters, not which letters they are. The tool stops and says so instead of giving you a ${name} file with wrong letters. Text in old Bijoy fonts such as SutonnyMJ keeps its font, so it reads right only on a computer that has that font. For both, ${name === "PowerPoint" ? "Bangla OCR" : `Scanned PDF to ${name}`} can give you the text as Unicode, because it reads how the page looks.`,
    },
    {
      q: "What happens to my file on the server?",
      a: `A program builds the ${name} file. No AI service sees your document. The upload is deleted when the work ends, and the new file as soon as your browser has it. If you leave early, both are deleted about ${SERVER.keepMinutes} minutes later. The file name is never sent.`,
    },
    LOCKED,
  ],
  related,
});
const TO_OFFICE: Record<string, LiveContent> = {
  "pdf-to-word": toOffice(
    "Word",
    "Convert PDF to Word, and check it against the original",
    "Choose the pages you need. All of them are selected at first.",
    [
      {
        q: "What does the Word file keep?",
        a: "Paragraphs, headings, lists, tables, columns, links, pictures, headers and footers, as things you can edit. Charts and drawings become pictures. Form fields and comments aren't carried over.",
      },
      {
        q: "Will it look the same as my PDF?",
        a: "Usually close. A PDF stores where each letter goes, not what is a paragraph or a table, so that has to be worked out. Reports, letters and invoices do best. Pages with many small text boxes, and long math formulas, need the most checking.",
      },
    ],
    ["word-to-pdf", "pdf-to-excel", "compress-pdf"],
  ),
  "pdf-to-excel": toOffice(
    "Excel",
    "Move tables from a PDF into Excel, with real numbers",
    "Choose the pages. Then choose whether you want only the tables or all the text too, and how many sheets.",
    [
      {
        q: "Can I calculate with the numbers?",
        a: "Yes. Amounts, percentages and dates become real values, also in Bangla digits and with lakh commas such as 12,34,567. Phone and account numbers stay as they're written, so no zero gets lost. Formulas aren't in a PDF, so you get their results only.",
      },
      { q: "Does it find tables without lines?", a: "Usually, when the columns line up. Check them, because the tool has to work out where each column begins." },
    ],
    ["excel-to-pdf", "pdf-to-word", "extract-pdf-pages"],
  ),
  "pdf-to-powerpoint": toOffice(
    "PowerPoint",
    "Turn PDF pages into slides that you can edit",
    "Choose the pages you need. Each one becomes a slide.",
    [
      {
        q: "What can I edit on the slides?",
        a: "Text, links and tables are real, and pictures can be moved. Charts and drawings become pictures. Animations and speaker notes aren't in a PDF, so they can't come back.",
      },
      { q: "What if my pages have different sizes?", a: "PowerPoint has one size for all slides. It takes the size of your first page, and other pages are made to fit." },
    ],
    ["powerpoint-to-pdf", "pdf-to-word", "pdf-to-jpg"],
  ),
};
const FROM_OFFICE: Record<string, LiveContent> = {
  "word-to-pdf": office(
    "Word",
    "DOCX and DOC",
    "Convert Word to PDF, in English or Bangla",
    "Add more files if you like. Each one becomes its own PDF.",
    [
      { q: "Do headings and links still work?", a: "Yes. Headings become bookmarks in the PDF, and links can still be clicked." },
      { q: "Can I convert only some pages?", a: "Convert the whole file first. Then use Extract Pages on the new PDF." },
    ],
    ["merge-pdf", "compress-pdf", "protect-pdf"],
  ),
  "excel-to-pdf": office(
    "Excel",
    "XLSX and XLS",
    "Convert Excel to PDF, with all columns on the page",
    "For wide sheets, choose whether to keep the page setup in the file or to shrink the sheet so all columns fit.",
    [
      { q: "Why are some columns on a separate page?", a: "The sheet is wider than the paper, so it breaks as it would in print. Choose Shrink to fit all columns on the page to keep them together." },
      { q: "Which sheets are converted?", a: "All of them except hidden ones, one after another in the same PDF. If the file has a print area, only that area is included." },
    ],
    ["merge-pdf", "extract-pdf-pages", "compress-pdf"],
  ),
  "powerpoint-to-pdf": office(
    "PowerPoint",
    "PPTX and PPT",
    "Convert PowerPoint to PDF, one slide on each page",
    "Add more files if you like. Each one becomes its own PDF.",
    [{ q: "What happens to animations, videos and notes?", a: "Each slide becomes one still page, with everything on it visible. Videos show a picture at most, and speaker notes are left out." }],
    ["merge-pdf", "compress-pdf", "add-page-numbers"],
  ),
};
const PRINT = [
  {
    q: "How exact is it?",
    a: "Clear print is read well, in Bangla and in English, also when the page is a bit crooked, sideways or in a shadow. No reader is perfect: blurry pictures, decorative letters, stamps over words and tables cause mistakes. The tool says which pages were hard to read, so that you can check those first.",
  },
  { q: "Can it read handwriting?", a: "No. It reads printed text only. Handwriting comes out as nonsense or not at all." },
  { q: "What if a page has both Bangla and English?", a: "Keep the language on Bangla and English. If a document has only Bangla, choosing Only Bangla makes slightly fewer mistakes." },
];
const ocr = (title: string, formats: string, first: string, last: string, faqs: LiveContent["faqs"], related: string[]): LiveContent => ({
  title,
  formats,
  limit: `Up to ${LIMITS.scanPages} pages or pictures at a time, ${total} in total`,
  privacy,
  steps: [first, "Choose the language, then select Read text. A full page takes a few seconds, or longer on an older phone.", last],
  faqs: [
    UPLOADED,
    ...faqs,
    ...PRINT,
    { q: "Why does the first page take longer?", a: "Your browser first fetches the part that reads text, up to 6 MB. Usually it keeps that for the next time. Your own file isn't sent anywhere." },
  ],
  related,
});
const scanTo = (name: string, title: string, last: string, faqs: LiveContent["faqs"], related: string[]): LiveContent => ({
  title,
  formats: "PDF, JPG, PNG",
  limit: `Up to ${SERVER.ocrPages} pages or pictures at a time, ${formatBytes(SERVER.uploadBytes)} in total`,
  privacy: "This tool uploads your file to our server. It's deleted as soon as you have the result.",
  steps: ["Drop your scan on the page, or choose photos of the pages from your phone.", `Choose the language and the pages. A page takes a few seconds to turn into ${name}.`, last],
  faqs: [
    ...faqs,
    ...PRINT,
    {
      q: "What happens to my file on the server?",
      a: `A program reads the pages. No AI service sees your document, and it isn't used to train anything. The upload is deleted when the work ends, and the result as soon as your browser has it. If you leave early, both are deleted about ${SERVER.keepMinutes} minutes later. The file name is never sent.`,
    },
  ],
  related,
});
const SAME_LOOK = {
  q: "Does the PDF look different afterwards?",
  a: "No. The words are added invisibly over the picture of the page, so you can search, select and copy them. The pages themselves aren't changed. Existing digital signatures won't be valid after any change.",
};
const OCR: Record<string, LiveContent> = {
  "ocr-pdf": ocr(
    "Make a scanned PDF searchable, in Bangla and English",
    "PDF, JPG, PNG",
    "Drop your scan on the page or choose it from your device. Several photos become one PDF.",
    "Compare the text with the page. Then download the searchable PDF, or copy the text.",
    [
      SAME_LOOK,
      {
        q: "My scan already has text, but it's wrong. What can I do?",
        a: "Set Scans that already have text to Read them again. The text that your scanner stored is taken out and replaced. Pages that were typed, not scanned, always keep their own text.",
      },
      LOCKED,
    ],
    ["bangla-ocr", process.env.SERVER_TOOLS ? "scanned-pdf-to-word" : "image-to-text", "pdf-to-text"],
  ),
  "bangla-ocr": ocr(
    "Read printed Bangla from a scan or photo",
    "PDF, JPG, PNG",
    "Drop your scan on the page, or choose photos of the pages from your phone.",
    "Compare the text with the page. Then copy it, or download it as a text file or a searchable PDF.",
    [
      { q: "Is the text Unicode?", a: "Yes. You can paste it into Word, Facebook or an email, search it, and edit it with Avro or any other Bangla keyboard." },
      {
        q: "Can it turn Bijoy or SutonnyMJ text into Unicode?",
        a: "Yes, from a PDF that shows it correctly. The tool reads how the page looks, not the letters stored behind it, so the old font doesn't matter. Copy the text from the result, because the PDF itself still holds the old letters too.",
      },
      SAME_LOOK,
    ],
    ["ocr-pdf", "image-to-text", "jpg-to-pdf"],
  ),
  "image-to-text": ocr(
    "Copy the text out of a photo or screenshot, in Bangla and English",
    "JPG, PNG",
    "Drop your pictures on the page or choose them from your device. Their order is the order of the text.",
    "Compare the text with the picture. Then copy it or download it as a text file.",
    [{ q: "How do I take a good photo of a page?", a: "Lay it flat, in even light, and hold the phone straight above it so that the page fills the picture. Tap the page to focus before you take the photo." }],
    ["bangla-ocr", "ocr-pdf", "jpg-to-pdf"],
  ),
};
const FROM_SCAN: Record<string, LiveContent> = {
  "scanned-pdf-to-word": scanTo(
    "Word",
    "Turn a scan or photos into a Word file that you can edit",
    "Select Convert to Word, compare the pages with your scan, then download the file.",
    [
      {
        q: "Will it look like my scan?",
        a: "Usually close. The tool looks for paragraphs, headings, columns, tables, bold words, colors and pictures. The font is the nearest common one, and slanted letters become upright. Forms with many small boxes need the most checking.",
      },
      { q: "What happens to stamps, signatures and logos?", a: "They're pictures in the Word file. So are words that the tool can't make sense of, because a picture is better than a wrong word." },
    ],
    ["ocr-pdf", "scanned-pdf-to-excel", "pdf-to-word"],
  ),
  "scanned-pdf-to-excel": scanTo(
    "Excel",
    "Turn scanned tables into Excel, in Bangla and English",
    "Choose whether you want only the tables or all the text too. Then select Convert to Excel, check the numbers and download the file.",
    [
      {
        q: "Can I calculate with the numbers?",
        a: "Yes. Amounts, percentages and dates become real values, also in Bangla digits. But a digit can be read wrong, so compare the totals with your scan before you rely on them.",
      },
      { q: "Does it find tables without lines?", a: "Usually, when the columns line up and the page is flat. Tables with lines come out best." },
    ],
    ["ocr-pdf", "scanned-pdf-to-word", "pdf-to-excel"],
  ),
};
const COMPRESS: LiveContent = {
  title: "Compress a PDF, and see what it does to the quality",
  formats: "PDF",
  limit: `One PDF, up to ${formatBytes(SERVER.uploadBytes)}`,
  privacy: "This tool uploads your PDF to our server. It's deleted as soon as you have the result.",
  steps: [
    CHOOSE,
    "Choose how much to compress it, or type the file size you need.",
    "Compare the pages before and after. Then download the new file, or try another setting.",
  ],
  faqs: [
    {
      q: "What happens to my file on the server?",
      a: `A program shrinks it. The upload is deleted when the work ends, and the new file as soon as your browser has it. If you leave early, both are deleted about ${SERVER.keepMinutes} minutes later.`,
    },
    { q: "How much smaller will my PDF get?", a: "It depends on the pictures in it. Scans and photos often shrink by more than half. A file that is mostly text is usually small already, so little can be saved." },
    { q: "Does the text get blurry?", a: "Real text stays sharp, because only pictures are compressed. In a scan the text is part of a picture, so check the comparison before you download." },
    { q: "Can I ask for an exact size, such as 1 MB?", a: "Yes. Choose A size I need. You get the best quality that fits. If the file can't get that small and stay readable, the tool says so and gives you the smallest version it could make." },
    { ...SAME, a: `${SAME.a} Pictures lose hidden details, such as where a photo was taken.` },
    LOCKED,
  ],
  related: ["split-pdf", "merge-pdf", "remove-pdf-metadata"],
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
    { q: "Does the PDF show where a photo was taken?", a: "No. Phones write the place, date and phone model inside each photo. This tool leaves those details out." },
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
    formats: "PDF, JPG and PNG, together if you like",
    limit: MIXED,
    privacy,
    steps: [
      "Add PDFs and images by dropping them on the page or choosing them from your device.",
      "Drag the files into order. To move, rotate or delete single pages, select Arrange pages.",
      "Select Merge, then download your new PDF.",
    ],
    faqs: [
      UPLOADED,
      {
        q: "What isn't carried into the merged file?",
        a: "Bookmarks, fillable form fields and attached files aren't kept. What was filled in stays, as plain text. Pages and links are kept. Existing digital signatures won't be valid in the new file, because it is a different document.",
      },
      { q: "Can I use only some pages of a file?", a: "Yes. Select Arrange pages to see every page of every file. You can mix, rotate, copy and delete them before merging." },
      { q: "How do images look in the merged file?", a: "Each one gets an A4 page of its own at full resolution, turned sideways if the image is wide. For other page sizes, use JPG to PDF first." },
      { q: "Can I merge a password-protected PDF?", a: "Not directly. Open it in Unlock PDF first, with its password, then add the new file here." },
      {
        q: "How large can the files be?",
        a: `You can add up to ${LIMITS.mergeFiles} files, ${total} in total. The work happens in your device's memory, so an older phone may manage less.`,
      },
    ],
    related: ["add-pages-to-pdf", "split-pdf", "organize-pdf-pages"],
  },
  "add-pages-to-pdf": {
    title: "Add pages from another PDF, exactly where you want them",
    formats: "PDF, plus JPG and PNG images as pages",
    limit: MIXED,
    privacy,
    steps: [
      "Drop the PDF you want to add to on the page, or choose it from your device.",
      "Select the page that should come before the new ones, then select Add pages and choose the other file.",
      "Move, rotate or delete any page. Then select Save PDF and download the new file.",
    ],
    faqs: [
      UPLOADED,
      { q: "Can I add only some pages of the other file?", a: "Yes. All its pages come in, already selected. Delete the ones you don't want before you save." },
      GONE,
      { q: "Are bookmarks and form fields kept?", a: "No. A file made from two others keeps pages and links, but not bookmarks, fillable form fields or attached files. What was filled in stays, as plain text. Existing digital signatures won't be valid either." },
      QUALITY,
      LOCKED,
    ],
    related: ["merge-pdf", "organize-pdf-pages", "insert-blank-pages"],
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
  "pdf-to-text": {
    ...onePdf,
    title: "Copy the text out of a PDF, without uploading it",
    privacy,
    steps: [CHOOSE, "Keep all pages, or choose the ones you need.", "Select Get text, compare it with the page, then copy it or download it as a text file."],
    faqs: [
      UPLOADED,
      { q: "Does Bangla text come out right?", a: "Yes, when the PDF was typed in Unicode, for example with Avro. PDFs in an old font such as SutonnyMJ hold other letters than they show. The result warns you about those pages." },
      { q: "Can it read a scan or a photo?", a: "No. A scan is a picture of a page, with no text in it. Use OCR PDF, which reads the picture." },
      { q: "What happens to the layout?", a: "Lines are joined into paragraphs, so the text flows when you paste it into Word or an email. Columns are read one after another, and the cells of a table row are separated by tabs. Fonts, colors and pictures are left out. A page with a complicated layout can come out in another order than you'd read it." },
      { q: "Are answers in a form included?", a: "Yes, next to their labels. Ticks in boxes are often drawings rather than text, and those are left out." },
      LOCKED,
    ],
    related: ["ocr-pdf", "pdf-to-word", "pdf-to-jpg"],
  },
  ...OCR,
  ...(process.env.SERVER_TOOLS ? { "compress-pdf": COMPRESS, ...FROM_SCAN, ...TO_OFFICE, ...FROM_OFFICE } : {}),
  "pdf-editor": {
    ...onePdf,
    title: "Edit a PDF in your browser: change words, add text, images and shapes",
    privacy,
    steps: [CHOOSE, "Select Edit text to change words that are already there, or add your own text, images, shapes, drawings and highlights. Everything can be undone.", "Select Save PDF, then download the new file."],
    faqs: [
      UPLOADED,
      { q: "Can I change the words that are already in my PDF?", a: "Often, yes. Select Edit text: every line you can change gets an outline. It keeps its font, size and color. If the font in the file lacks a letter you type, that line switches to a similar font and the editor tells you. Text changes one line at a time, so the lines after it don't move." },
      { q: "Why can't I change some words?", a: "Scans and photos hold a picture of words, not words. Some files also store text in a way that can't be changed safely, including old Bangla fonts such as SutonnyMJ. You can still add new text and images on those pages." },
      { q: "Can I write in Bangla?", a: "Yes. Conjuncts and vowel signs come out right, the reader doesn't need a Bangla font, and the words can be searched and copied." },
      { q: "Is the old text really gone when I change or delete it?", a: "It's taken out of the page, not covered up. The same words can still exist elsewhere in the file, such as in bookmarks, comments or a second copy of the page's text, so don't use this to hide private information. A shape drawn over words covers them but doesn't remove them." },
      { q: "Does anything else in the file change?", a: "No. Links, bookmarks and form fields stay, unless you add or delete pages. Then the editor warns you. Existing digital signatures won't be valid after any change." },
      LOCKED,
    ],
    related: ["annotate-pdf", "organize-pdf-pages", "watermark-pdf"],
  },
  "annotate-pdf": {
    ...onePdf,
    title: "Highlight, comment and draw on a PDF",
    privacy,
    steps: [CHOOSE, "Drag over words to highlight, underline or strike them out. Add notes, drawings, boxes and arrows, and write a comment on any of them.", "Select Save PDF, then download the file with your comments in it."],
    faqs: [
      UPLOADED,
      { q: "Can others see and answer my comments?", a: "Yes. They're saved as standard PDF comments, so apps such as Adobe Acrobat can list them, and people can reply to them or remove them." },
      { q: "Does this change the page itself?", a: "No. Everything you add lies on top of the page. To change the page, use PDF Editor." },
      { q: "Can I highlight a scanned page?", a: "Yes. A scan has no words to follow, so drag a box over the part you want to highlight." },
      { q: "Can I change comments that are already in the file?", a: "Not here yet. They stay in the file as they are." },
      { q: "Are bookmarks and form fields kept?", a: "Yes, unless you add or delete pages. Then the tool warns you. Existing digital signatures won't be valid after any change." },
      LOCKED,
    ],
    related: ["pdf-editor", "watermark-pdf", "add-page-numbers"],
  },
  "fill-pdf-form": {
    ...onePdf,
    title: "Fill in a PDF form in your browser, in English or Bangla",
    privacy,
    steps: [CHOOSE, "Type in the fields on the page, or go through them in the list. Required fields that are still empty are marked.", "Select Save PDF. Keep the form fillable, or lock the answers so that nobody can type over them."],
    faqs: [
      UPLOADED,
      { q: "My form has blanks, but I can't type in them. Why?", a: "Then the blanks are only printed on the page. Open it in Detect Form Fields, which finds them and turns them into fields. Or type anywhere on the page with PDF Editor." },
      { q: "Can I answer in Bangla?", a: "Yes. Conjuncts and vowel signs come out right in the saved file. If you or others go on typing in another app, that app chooses the font itself, and some can't show Bangla." },
      { q: "What does locking the answers do?", a: "It makes the answers part of the page, like printed text. The fields are gone, so nobody can type over them. It isn't a security feature: someone with a PDF editor can still change the page." },
      { q: "Do totals and other calculations work?", a: "No. Some forms work out values with small scripts, which don't run here. Those fields are marked, so that you can fill them in yourself." },
      { q: "Can I sign the form here?", a: "Not yet. Signature fields stay in the file, so that you can sign in another app after you've saved the form." },
      LOCKED,
    ],
    related: ["detect-form-fields", "create-pdf-form", "pdf-editor"],
  },
  "create-pdf-form": {
    ...onePdf,
    title: "Turn a PDF into a form that people can fill in",
    privacy,
    steps: [CHOOSE, "Add text fields, checkboxes, choices, dropdowns, dates and places to sign. Or select Find blanks to start with the ones on the page. Fields that the PDF already has can be changed too.", "Select Save PDF, then download the fillable form."],
    faqs: [
      { q: "Are my files uploaded anywhere?", a: "No. The work runs in your browser, on your own device. If you save a template, only the fields are kept, in your browser, until you delete it." },
      { q: "Can people fill in the form in other apps?", a: "Yes. The fields are standard PDF fields, which apps such as Adobe Acrobat Reader and most browsers can fill in. They can also use our Fill PDF Form." },
      { q: "What are templates for?", a: "To use the same fields again. If you have several PDFs with the same layout, make the form once, save it as a template, and put it on the others. Templates are saved in this browser only, so you won't see them on another device." },
      { q: "Can I use Bangla?", a: "Yes, for the names, the choices in a list and the answers. When someone types an answer in another app, that app chooses the font, and some can't show Bangla." },
      { q: "What does a signature field do?", a: "It marks where someone can sign with a digital signature, in an app that supports it. It isn't a picture of a signature." },
      { q: "Do the scripts of my form keep working?", a: "They stay in the file. But if you rename or delete a field that a script uses, that script stops working." },
      LOCKED,
    ],
    related: ["detect-form-fields", "fill-pdf-form", "pdf-editor"],
  },
  "detect-form-fields": {
    ...onePdf,
    title: "Find the blanks in a PDF and make them fillable",
    privacy,
    steps: [CHOOSE, "We look at every page for boxes, table cells, circles and lines to write on, and put a field on each. Check them: move, change or delete what isn't right, and add what's missing.", "Select Save PDF, then download the fillable form."],
    faqs: [
      { q: "Are my files uploaded anywhere?", a: "No. Finding the blanks happens in your browser too, without AI and without a server." },
      { q: "Does it find every blank?", a: "Not always. It can miss one, or take an empty box for a blank. That's why you see every field before you save, and can add or delete some. Forms with clear lines and boxes work best." },
      { q: "Does it work with scans?", a: "Yes, if the page is straight and the lines are clear. A scan has no text of its own, so the fields get plain names such as Text 1. You can rename them." },
      { q: "How do the fields get their names?", a: "From the words beside or above them, in English or Bangla. Blanks for a date or a signature become date and signature fields." },
      LOCKED,
    ],
    related: ["create-pdf-form", "fill-pdf-form", "pdf-editor"],
  },
  "pdf-header-footer": {
    ...onePdf,
    title: "Add a header and footer to a PDF, in English or Bangla",
    privacy,
    steps: [CHOOSE, "Type in the places you want at the top and bottom of the page. The page number, the date and the file name can fill themselves in. The preview shows the real result.", "Select Add header and footer, then download the new PDF."],
    faqs: [
      UPLOADED,
      { q: "Can I write in Bangla?", a: "Yes. Conjuncts and vowel signs come out right, and page numbers and dates can be in Bangla too." },
      { q: "What if there's already text at the edge of the page?", a: "The new text goes on top of it. Look at the preview, and choose another place or distance from the edge if they touch." },
      { q: "Can page numbers start at another number?", a: "Here they follow the pages of the file. To start at another number, use Page Numbers." },
      { q: "Can I remove a header that's already in the PDF?", a: "Not here. This tool only adds text. In PDF Editor you can delete lines of text one by one." },
      SAME,
      LOCKED,
    ],
    related: ["add-page-numbers", "watermark-pdf", "stamp-pdf"],
  },
  "stamp-pdf": {
    ...onePdf,
    title: "Stamp a PDF as approved, paid or confidential, in English or Bangla",
    privacy,
    steps: [CHOOSE, "Choose a stamp or type your own words, with a name or date below if you like. Point at the place on the page where it should go.", "Select Add stamp, then download the new PDF."],
    faqs: [
      UPLOADED,
      { q: "Can I use a picture of my own stamp?", a: "Not here. To put a picture on every page, use Watermark. To put it in one place, use PDF Editor." },
      { q: "Is a stamp a signature?", a: "No. It shows words on the page and proves nothing about who put it there. Anyone can add one." },
      { q: "Can someone remove the stamp?", a: "Someone with a PDF editor can. It's part of the page, but it isn't locked." },
      SAME,
      LOCKED,
    ],
    related: ["watermark-pdf", "pdf-header-footer", "pdf-editor"],
  },
  "crop-pdf": {
    ...onePdf,
    title: "Crop the pages of a PDF, without uploading it",
    privacy,
    steps: [CHOOSE, "Drag the frame around what should stay, or type how many millimeters to cut off. Trim empty margins finds the frame for you.", "Select Crop PDF, then download the new file."],
    faqs: [
      UPLOADED,
      { q: "Is the part I cut off deleted?", a: "No. It's hidden, and someone with a PDF editor can bring it back. Don't use cropping to hide private information. For that, use Redact PDF." },
      { q: "Can I crop some pages differently?", a: "Yes, in rounds. Choose the first pages, crop them, then open the new file and crop the others. Pages that you don't choose stay as they are." },
      { q: "Does the text get larger?", a: "Not in the file. The page gets smaller, so apps that fit it to the screen show the text larger." },
      { q: "Does this lower the quality?", a: "No. Only the visible area of each page changes." },
      SAME,
      LOCKED,
    ],
    related: ["organize-pdf-pages", "redact-pdf", "compress-pdf"],
  },
  "change-pdf-page-size": {
    ...onePdf,
    title: "Change the page size of a PDF to A4, Letter or your own size",
    privacy,
    steps: [CHOOSE, "Pick the new size. The preview shows the real result on the first page you change.", "Select Change size, then download the new PDF."],
    faqs: [
      UPLOADED,
      { q: "Is anything cut off or stretched?", a: "Not with Grows or shrinks to fit. Everything keeps its shape, and where the new page has other proportions, two edges stay white. With Keeps its size, whatever doesn't fit on a smaller page is hidden, but not deleted from the file." },
      { q: "Can I still select and search the text?", a: "Yes. Text stays text, and drawings stay sharp. Nothing is turned into a picture." },
      { q: "Do links, comments and form fields still work?", a: "Yes. They move and grow with the page, and so do the places that bookmarks lead to. Existing digital signatures won't be valid after any change." },
      { q: "Can I change only some pages?", a: "Yes. Type their numbers, for example 1-3, 5. The others stay as they are." },
      LOCKED,
    ],
    related: ["crop-pdf", "grayscale-pdf", "organize-pdf-pages"],
  },
  "grayscale-pdf": {
    ...onePdf,
    title: "Make a color PDF gray, without uploading it",
    privacy,
    steps: [CHOOSE, "Select Make it gray. Every page is changed and then checked for color that's left.", "Compare the pages with your original, then download the new PDF."],
    faqs: [
      UPLOADED,
      { q: "Does this save color ink?", a: "The file has shades of gray in place of colors. Some printers still mix gray from color ink, so also choose black and white, or grayscale, in the print window." },
      { q: "Is the result only black and white?", a: "It has all shades of gray, so photos and charts stay readable. Two colors that are equally bright can look the same, though, for example in a chart." },
      { q: "Can I still select and search the text?", a: "Yes. Text stays text, and links, bookmarks and form fields stay as they were. Existing digital signatures won't be valid after any change." },
      { q: "Can I get the colors back?", a: "Not from the new file. Your original isn't changed, so keep it if you may need the colors." },
      { q: "Do pictures lose quality?", a: "Only their color, in nearly all files. Pictures above 16 megapixels, such as scans at 600 dpi, are made a little smaller." },
      LOCKED,
    ],
    related: ["change-pdf-page-size", "crop-pdf", "watermark-pdf"],
  },
  "pdf-links-and-bookmarks": {
    ...onePdf,
    title: "Add links and bookmarks to a PDF",
    privacy,
    steps: [CHOOSE, "Select Add link and drag a box over the words or picture. Then say where it leads: a web address, an email address or a page. Add bookmarks for the pages people look for.", "Select Save PDF, then download the new file."],
    faqs: [
      UPLOADED,
      { q: "Can I change links that are already in the PDF?", a: "Yes. They show as boxes on the page. You can move them, change where they lead, or delete them." },
      { q: "Do links look different on the page?", a: "No. A link is an invisible area over the page. To make words look like a link, color or underline them in PDF Editor." },
      { q: "What are bookmarks?", a: "A list of places in the document that PDF readers show beside the pages. They can have levels, like chapters and sections. Many phone apps don't show them." },
      { q: "Can I name bookmarks in Bangla?", a: "Yes." },
      { q: "Does anything else in the file change?", a: "No. Links and bookmarks that you leave alone stay as they were too. Existing digital signatures won't be valid after any change." },
      LOCKED,
    ],
    related: ["pdf-editor", "organize-pdf-pages", "attach-files-to-pdf"],
  },
  "attach-files-to-pdf": {
    ...onePdf,
    limit: `One PDF and any number of files, ${total} in total`,
    title: "Attach files to a PDF, and send everything as one file",
    privacy,
    steps: [CHOOSE, "Add the files that should go with it, such as a spreadsheet or photos. You can also remove files that are already attached.", "Select Save PDF, then download the new file."],
    faqs: [
      UPLOADED,
      { q: "How do people open the attached files?", a: "In the list of attachments of an app such as Adobe Acrobat, or here with Attachment Viewer. Many phone apps and browsers don't show attached files, so tell people that they're there." },
      { q: "Which kinds of file can I attach?", a: "Any kind. Adobe Acrobat doesn't open some of them, such as programs and ZIP files, because they can be harmful." },
      { q: "Do attached files show on the pages?", a: "No. The pages stay as they are. To add the pages of another PDF, use Merge PDF." },
      SAME,
      LOCKED,
    ],
    related: ["pdf-attachment-viewer", "remove-pdf-attachments", "merge-pdf"],
  },
  "remove-pdf-attachments": {
    ...onePdf,
    title: "Remove the files attached to a PDF",
    privacy,
    steps: [CHOOSE, "See which files are inside. Keep the ones you need, and save a copy of any before it goes.", "Select Remove files, then download the new PDF."],
    faqs: [
      UPLOADED,
      { q: "Are the files really gone?", a: "Yes. They're taken out of the new PDF, not just out of the list, so the file also gets smaller. Your original file isn't changed." },
      { q: "Which files does it find?", a: "Files in the PDF's list of attachments, and files pinned to a page with a paperclip or another icon. Pictures, sounds and videos that are part of a page stay." },
      { q: "Why does an electronic invoice have an attachment?", a: "Some invoices carry the same figures in a file for accounting programs. Without it, those programs can't read the invoice, so keep it unless you're sure." },
      SAME,
      LOCKED,
    ],
    related: ["pdf-attachment-viewer", "remove-pdf-metadata", "compress-pdf"],
  },
  "pdf-attachment-viewer": {
    ...onePdf,
    title: "See and save the files inside a PDF",
    privacy,
    steps: [CHOOSE, "See each attached file with its name and size, and the page it's pinned to.", "Save the files you want, or all of them as a ZIP."],
    faqs: [
      UPLOADED,
      { q: "Is it safe to open attached files?", a: "Saving them does nothing by itself. Opening one is like opening a file from an email, so only open files from people you trust. We don't check them for viruses." },
      { q: "Can I use a password-protected PDF?", a: "Yes. Enter its password when the tool asks. The password stays in your browser." },
      { q: "Why is nothing found in my PDF?", a: "Then no files are attached. Pictures on the pages aren't attachments. To save those, use PDF to JPG or PDF to PNG." },
    ],
    related: ["attach-files-to-pdf", "remove-pdf-attachments", "pdf-metadata-viewer"],
  },
  "watermark-pdf": {
    ...onePdf,
    title: "Add a watermark to a PDF, in English or Bangla",
    privacy,
    steps: [CHOOSE, "Type your text or choose a logo, then set its position, size and strength. The preview shows the real result.", "Select Add watermark, then download the new PDF."],
    faqs: [
      UPLOADED,
      { q: "Can I write the watermark in Bangla?", a: "Yes. Conjuncts and vowel signs come out right, and the reader doesn't need a Bangla font." },
      { q: "Can someone remove the watermark?", a: "Someone with a PDF editor can. A watermark tells people what a document is. It doesn't stop them from copying it." },
      SAME,
      LOCKED,
    ],
    related: ["add-page-numbers", "protect-pdf", "organize-pdf-pages"],
  },
  "add-page-numbers": {
    ...onePdf,
    title: "Add page numbers to a PDF, in English or Bangla",
    privacy,
    steps: [CHOOSE, "Choose the language, style, position and pages. The preview shows the real result.", "Select Add page numbers, then download the new PDF."],
    faqs: [
      UPLOADED,
      { q: "How do I leave the cover without a number?", a: "In Pages to number, start at page 2, for example 2-20. The first number stays 1 unless you change it." },
      { q: "Can I search for the numbers in the new PDF?", a: "English numbers are ordinary text. Bangla numbers are placed as sharp pictures so that they look right everywhere, which means they can't be searched or copied." },
      SAME,
      LOCKED,
    ],
    related: ["watermark-pdf", "organize-pdf-pages", "merge-pdf"],
  },
  "protect-pdf": {
    ...onePdf,
    title: "Protect a PDF with a password, without uploading it",
    privacy,
    steps: [CHOOSE, "Type a password twice. Nobody can recover it, so keep it somewhere safe.", "Select Protect PDF, then download the locked file."],
    faqs: [
      { q: "Are my file and password sent anywhere?", a: "No. The file is encrypted in your browser, on your own device. We never see the file or the password." },
      { q: "How strong is the protection?", a: "It uses AES with a 256-bit key, the strongest encryption in the PDF standard. A short or common password can still be guessed, so choose a long one." },
      { q: "What if I forget the password?", a: "The file can't be opened without it, and we can't help, because we never had it. Your original file isn't changed, so keep that too." },
      { q: "Which apps can open the file?", a: "Any reader that supports PDF 2.0 encryption, which includes current browsers and most apps from the last ten years. Very old apps may not open it." },
    ],
    related: ["unlock-pdf", "remove-pdf-metadata", "watermark-pdf"],
  },
  "unlock-pdf": {
    ...onePdf,
    title: "Remove a password from a PDF when you know it",
    privacy,
    steps: [CHOOSE, "Type the password. For a file that opens freely but can't be printed or copied, type the owner's password.", "Select Unlock PDF, then download a copy that opens without a password."],
    faqs: [
      { q: "Are my file and password sent anywhere?", a: "No. The file is opened in your browser, on your own device. We never see the file or the password." },
      { q: "Can you open a PDF if I don't know the password?", a: "No. This tool doesn't guess or break passwords. Ask the person who made the file." },
      { q: "Am I allowed to unlock any file?", a: "Unlock only files that are yours, or that you have permission to change." },
      { q: "Does anything else in the file change?", a: "No. Only the password and restrictions are removed. Your original file isn't changed." },
    ],
    related: ["protect-pdf", "pdf-permissions", "merge-pdf"],
  },
  "pdf-metadata-viewer": {
    ...onePdf,
    title: "See the metadata hidden in a PDF",
    privacy,
    steps: [CHOOSE, "If the file is locked, type its password.", "Read the details: author, dates, apps used, page sizes, attached files and more."],
    faqs: [
      UPLOADED,
      { q: "What is metadata?", a: "Details a file carries about itself, such as its author, when it was made and with which app. People often share them without knowing." },
      { q: "What are photos with camera details?", a: "Photos that still carry what the camera wrote in them. That can include the date, the phone model and the place." },
      { q: "Can I delete these details?", a: "Yes, with Remove Metadata." },
    ],
    related: ["remove-pdf-metadata", "pdf-permissions", "protect-pdf"],
  },
  "remove-pdf-metadata": {
    ...onePdf,
    title: "Remove metadata from a PDF before you share it",
    privacy,
    steps: [CHOOSE, "Look through the details the file carries now.", "Select Remove metadata, then download the clean copy."],
    faqs: [
      UPLOADED,
      { q: "What is removed?", a: "Title, author, dates and app names, in both places a PDF keeps them, data left by editing apps, and details that cameras write in JPG photos, such as date and place. Unused leftovers in the file go too." },
      { q: "What stays?", a: "Everything you can see, plus comments with their authors' names, form entries, attached files and links. Check those yourself. Remove Attachments takes out attached files. To delete words from a page, use Redact PDF." },
      { q: "Will the pages look different?", a: "No. Pages and photos keep their full quality. Existing digital signatures won't be valid after the change." },
      LOCKED,
    ],
    related: ["pdf-metadata-viewer", "redact-pdf", "protect-pdf"],
  },
  "redact-pdf": {
    ...onePdf,
    title: "Black out private words in a PDF, and delete what's under the black",
    privacy,
    steps: [CHOOSE, "Select Find words to cover a name or number everywhere. Or drag over words, pictures and signatures yourself.", "Select Redact PDF, check the new file, then share it."],
    faqs: [
      UPLOADED,
      { q: "Can someone remove the black boxes?", a: "There's nothing under them. Each page you cover is made anew as a sharp picture with the black already in it. Its old text, pictures, links, comments and form entries don't go into the new file." },
      { q: "Why do those pages become pictures?", a: "A PDF can hold the same words several times: as text you see, as hidden text and inside a scan. A picture has only what you can see. The price is that you can't select or search words on those pages. Other pages keep their text." },
      { q: "What else is left out?", a: "Bookmarks, attached files, scripts, and details such as title and author, because they can repeat what you covered. Answers in form fields on other pages stay, as plain text." },
      { q: "What stays?", a: "Everything on pages where you covered nothing, including comments and links. Before saving, the tool tells you if words that you covered are also in other places." },
      { q: "Does Find words find everything?", a: "It finds typed words, also in filled form fields, comments and link addresses. It can't read scans, words inside pictures, or Bangla typed in old fonts such as SutonnyMJ. It names those pages, so that you can look at them yourself." },
      { q: "Can people guess what was there?", a: "Sometimes. A black box shows how long a word was, and the words around it can give it away. Cover a bit more than the word itself if that matters." },
      { q: "Can I use it for Bangla?", a: "Yes. You can search in Bangla, and covering works with any language." },
      { q: "Does this make a document safe to publish?", a: "It deletes what you cover, but only you can judge what has to be covered. For legal or official papers, let a second person check the new file." },
      LOCKED,
    ],
    related: ["remove-pdf-metadata", "protect-pdf", "pdf-editor"],
  },
  "pdf-permissions": {
    ...onePdf,
    title: "Check what a PDF lets you do",
    privacy,
    steps: [CHOOSE, "If the file is locked, type its password.", "See whether its owner allows printing, copying, commenting and editing, and how it's encrypted."],
    faqs: [
      UPLOADED,
      { q: "Why can't I print or copy from a PDF?", a: "Its owner may have switched that off. This tool shows which actions are allowed." },
      { q: "Do these settings protect a document?", a: "Only a little. They ask the reading app to block an action, and not every app does. For real protection, set a password that's needed to open the file." },
      { q: "How do I remove the restrictions?", a: "Use Unlock PDF with the owner's password." },
    ],
    related: ["unlock-pdf", "protect-pdf", "pdf-metadata-viewer"],
  },
  "sign-pdf": {
    ...onePdf,
    title: "Sign a PDF on your phone or computer",
    privacy,
    steps: [CHOOSE, "Choose Signature. Draw it with a finger or mouse, type your name, or use a photo of your signature on paper.", "Drag it into place, and add initials or the date if you need them. Then select Save PDF and download the signed file."],
    faqs: [
      { q: "Is my signature stored anywhere?", a: "No. It's made in your browser and is only in the PDF you save. When you close the page, it's gone." },
      { q: "Is this a digital signature with a certificate?", a: "No. It's a signature that people can see, like ink on paper. It becomes part of the page, but it doesn't prove who signed or show whether the file was changed later. If someone asks for a certificate, for example a government office, you need a licensed service." },
      { q: "Will it be accepted?", a: "That depends on your country, on the kind of document and on who receives it. Many everyday papers are fine with it. For contracts and official papers, ask the other side first." },
      { q: "Can I use a photo of my signature?", a: "Yes. Sign on white paper with a dark pen and take a photo from close by. The tool takes the paper away, so only the ink is left. Shadows are usually no problem." },
      { q: "Can I put my initials on every page?", a: "Yes. Add them to one page, move them to the right place, then select On every page." },
      { q: "Can I sign a PDF that someone else has signed?", a: "If the other signature is only a picture, yes. If it's a digital one with a certificate, any change to the file makes it invalid, so ask how they want you to sign." },
      LOCKED,
    ],
    related: ["fill-pdf-form", "pdf-editor", "protect-pdf"],
  },
  "flatten-pdf": {
    ...onePdf,
    title: "Flatten a PDF, so that forms and comments can't be changed",
    privacy,
    steps: [CHOOSE, "Choose whether form fields, comments, or both become part of the page.", "Select Flatten PDF, compare the pages, then download the new file."],
    faqs: [
      { q: "What does flattening do?", a: "It turns answers in a form, notes, highlights and drawings into ordinary parts of the page. They look the same, but can't be edited, moved or deleted like before. It also helps when they don't show or print in some apps." },
      { q: "Can someone still change the PDF?", a: "With a PDF editor, yes, like any page. Flattening only removes the easy way. To stop people from opening the file, use Protect PDF." },
      { q: "Does it hide what's under a drawn box?", a: "No. Text under a box stays in the file, and people can copy it. Use Redact PDF to remove it for good." },
      { q: "What happens to words inside a note?", a: "Only what shows on the page is kept. Words that appear when you open a note aren't, and the result says how many comments had some." },
      SAME,
      LOCKED,
    ],
    related: ["fill-pdf-form", "annotate-pdf", "protect-pdf"],
  },
  "extract-pdf-images": {
    ...onePdf,
    title: "Save the pictures in a PDF as image files",
    privacy,
    steps: [CHOOSE, "Keep all pages, or choose the ones you need.", "Select Get pictures. Save one, or all of them as a ZIP."],
    faqs: [
      UPLOADED,
      { q: "Do the pictures lose quality?", a: "No. Photos are usually stored as JPG, and those come out exactly as they are in the file. Other kinds are saved as PNG, which loses nothing, or as a JPG of high quality when they're photos." },
      { q: "Why is a chart or logo missing?", a: "It's probably drawn with lines and shapes, so there's no picture to save. Use PDF to PNG to save the whole page as an image, then cut out the part you need." },
      { q: "Why is one picture in several pieces?", a: "Some apps cut pictures into strips when they make a PDF. The file holds only the pieces, so that's how they come out." },
      { q: "Can I use the pictures I find?", a: "Being able to save a picture doesn't make it yours. Check who owns it before you publish it." },
      LOCKED,
    ],
    related: ["pdf-to-jpg", "pdf-to-png", "jpg-to-pdf"],
  },
  "extract-pdf-links": {
    ...onePdf,
    title: "List every link in a PDF, with the address it leads to",
    privacy,
    steps: [CHOOSE, "Select Find links.", "Read the list, copy the addresses, or download it as a CSV file that opens in Excel."],
    faqs: [
      UPLOADED,
      { q: "Which links does it find?", a: "Links you can click, with the words they stand on and the page. It also lists web and email addresses that are only written in the text." },
      { q: "Can I check whether a link is safe?", a: "You see the full address here before you open anything. If the words say one thing and the address leads somewhere else, don't open it. The tool itself doesn't visit any link." },
      { q: "Why is an address cut off?", a: "If a written address runs over two lines, only the first part is found. Links you can click are always complete." },
      LOCKED,
    ],
    related: ["pdf-links-and-bookmarks", "pdf-to-text", "extract-pdf-images"],
  },
  "detect-page-orientation": {
    ...onePdf,
    title: "Find pages that lie sideways or upside down, and turn them",
    privacy,
    steps: [CHOOSE, "Select Check pages. Each page is read to see which way up it is.", "Look at the pages it found, then turn them all at once and download the new PDF."],
    faqs: [
      UPLOADED,
      { q: "Does it work with scans?", a: "Yes. It reads the words on the picture, in Bangla and English, which takes a few seconds for each page. The first time, your browser also fetches the part that reads text, up to 6 MB." },
      { q: "What if a page has no words?", a: "Then the tool can't tell, and says so. Turn that page yourself in Rotate PDF." },
      { q: "A wide table was printed sideways on purpose. Is it changed too?", a: "Only if you want. Select a page to leave it as it is." },
      SAME,
      LOCKED,
    ],
    related: ["rotate-pdf", "ocr-pdf", "organize-pdf-pages"],
  },
  "pdf-font-inspector": {
    ...onePdf,
    title: "See which fonts a PDF uses, and whether they're in the file",
    privacy,
    steps: [CHOOSE, "If the file is locked, type its password.", "Read the list: each font, its kind, whether it's stored in the file, and the pages that use it."],
    faqs: [
      UPLOADED,
      { q: "Why does it matter whether a font is in the file?", a: "If it isn't, each device uses a similar font of its own. The text can then look different, or not fit. Print shops usually ask for all fonts to be in the file." },
      { q: "How do I put a missing font in the file?", a: "That has to happen where the PDF is made. In Word, saving as PDF does it by itself for most fonts." },
      { q: "Why does copied Bangla text come out wrong?", a: "The PDF may use an old font such as SutonnyMJ, which stores English letters and only looks like Bangla. This tool names those fonts. Bangla OCR can read the page and give you the right text." },
      { q: "Can I save the fonts?", a: "No. Fonts have owners and licences, so the tool only names them." },
    ],
    related: ["pdf-metadata-viewer", "pdf-to-text", "bangla-ocr"],
  },
  "pdf-accessibility-checker": {
    ...onePdf,
    title: "Check whether a screen reader can use your PDF",
    privacy,
    steps: [CHOOSE, "The tool looks for text, tags, language, title, picture descriptions, headings, tables and form fields.", "Read what needs work and how to fix it, then check the last points yourself."],
    faqs: [
      UPLOADED,
      { q: "What is a screen reader?", a: "An app that reads a document aloud to people who can't see it well. It needs more than words on a page: which language it is, what's a heading, and what a picture shows." },
      { q: "Does a good result mean that my PDF meets a standard or a law?", a: "No. This is a first check of the most common problems. A standard such as PDF/UA has many more rules, and some of them only a person can judge." },
      { q: "Can the tool fix what it finds?", a: "Not yet. Most problems are best fixed in the app that made the PDF, such as Word, and the result says where. For scans it can take you to OCR PDF." },
      LOCKED,
    ],
    related: ["ocr-pdf", "pdf-font-inspector", "pdf-metadata-viewer"],
  },
  "repair-pdf": {
    ...onePdf,
    title: "Repair a damaged PDF that won't open",
    privacy,
    steps: ["Drop the damaged PDF on the page or choose it from your device. The repair starts right away.", "Read what was wrong, and look at every page.", "Download the repaired PDF."],
    faqs: [
      UPLOADED,
      { q: "What kinds of damage can it repair?", a: "A missing or wrong index, which is the most common reason why a PDF won't open. Also files that were cut off while downloading, or that have something extra at the start or end." },
      { q: "What can't be repaired?", a: "Anything that's no longer in the file. If half of a download is missing, the pages in that half are gone. A file whose contents were changed, for example by an old transfer program, can also be lost. The tool tells you when no page can be read." },
      { q: "Is my old file changed?", a: "No. You get a new file, and the old one stays as it is. Keep it until you've looked at every page of the new one." },
      { q: "Does it work with a locked PDF?", a: "Not directly. Open it in Unlock PDF first, with its password. If it's locked and also badly damaged, it can't be repaired here." },
      FREE,
    ],
    related: ["merge-pdf", "optimize-pdf-for-web", "pdf-to-text"],
  },
  "optimize-pdf-for-web": {
    ...onePdf,
    title: "Make a PDF open faster on your website",
    privacy,
    steps: [CHOOSE, "Select Optimize for web.", "Download the new PDF and upload it to your website in place of the old one."],
    faqs: [
      UPLOADED,
      { q: "What does it do?", a: "It puts what the first page needs at the start of the file, with an index of the other pages. A browser can then show the first page while the rest is still loading. This is called linearizing, or fast web view." },
      { q: "When does it help?", a: "With large PDFs that people open in their browser. The website's server must be able to send parts of a file, which nearly all can. It makes no difference for a file on your own computer." },
      { q: "Does the file get smaller?", a: "No, it stays about the same size. Pictures and text aren't changed." },
      SAME,
      LOCKED,
    ],
    related: ["compress-pdf", "grayscale-pdf", "remove-pdf-metadata"],
  },
  "validate-pdf-signatures": {
    ...onePdf,
    title: "Check whether a signed PDF was changed",
    privacy,
    steps: ["Drop the signed PDF on the page or choose it from your device.", "See for each signature who made it, when, and whether the file is still the same.", "If something was added later, download the version that was signed and compare."],
    faqs: [
      UPLOADED,
      { q: "What does it check?", a: "A digital signature stores a sum of the file, locked with the signer's key. The tool works out the sum again and compares. If a single letter was changed, it doesn't match." },
      { q: "Does it prove who signed?", a: "No. It shows the name in the certificate and who issued it, but it has no list of issuers that can be trusted, and it doesn't ask whether a certificate was withdrawn. Adobe Acrobat can check both. If a lot depends on the signature, do that too." },
      { q: "Can it check a signature that I see on the page?", a: "Only if there's a digital signature behind it. A drawn, typed or scanned signature is a picture, and a picture can be copied by anyone." },
      { q: "Why does it say that something was added later?", a: "People can sign one after another, and each signature is added at the end of the file. Filling in a form does the same. What was signed first is still in the file, and you can download that version." },
      { q: "Will a signature stay valid if I edit the PDF?", a: "No. Any tool that changes a PDF, including the ones here, breaks its digital signatures. That's what they're for. Keep the signed file as it is." },
    ],
    related: ["sign-pdf", "compare-pdf", "pdf-metadata-viewer"],
  },
  "compare-pdf": {
    formats: "PDF",
    limit: `Two PDFs, up to ${total} each`,
    title: "Compare two versions of a PDF and see what changed",
    privacy,
    steps: ["Drop the older version on the page, then the newer one.", "Select Compare. Changed, added and removed words are marked in the newer version.", "Go through the pages, or download the marked PDF."],
    faqs: [
      UPLOADED,
      { q: "What does it find?", a: "Words that were changed, added or removed, even when the text moved to another line or page. On pages where all words are the same and in the same place, it also finds pictures, colors and lines that look different." },
      { q: "What does it miss?", a: "On a page where the text changed or moved, it doesn't compare pictures and colors. Text that only moved to another place in the document shows as removed in one place and added in the other. If the two PDFs were made by different apps, the order of the words can differ, and that shows as changes too." },
      { q: "Can I compare scans?", a: "Only by how they look, and two scans of the same paper are never quite the same. Read both with OCR PDF first, then compare the new files." },
      { q: "What's in the PDF I download?", a: "Your newer version, with the changes marked as comments. Open a comment to see what was there before. Your own files aren't changed." },
      LOCKED,
    ],
    related: ["pdf-editor", "annotate-pdf", "validate-pdf-signatures"],
  },
  "text-to-pdf": {
    formats: "TXT",
    limit: `${formatBytes(LIMITS.textBytes)} of text`,
    title: "Turn a text file into a PDF",
    privacy,
    steps: ["Drop a TXT file on the page, or paste your text.", "Choose the page size, the font and the letter size.", "Select Make PDF, look at the pages and download it."],
    faqs: [
      UPLOADED,
      { q: "Does it work with Bangla?", a: "Yes. Bangla letters and conjuncts come out right, and the words in the PDF can be searched and copied. Text in an old font such as Bijoy isn't stored as Bangla letters, so it doesn't work." },
      { q: "Are my lines and empty lines kept?", a: "Yes. Lines that are too long for the page go on in the next row. If your text has columns made with spaces, choose Courier style and a small letter size." },
      { q: "Can I add headings or bold words?", a: "Not in plain text. Markdown to PDF can do that, or use Word to PDF for a document that's already formatted." },
      FREE,
    ],
    related: ["markdown-to-pdf", "word-to-pdf", "add-page-numbers"],
  },
  "markdown-to-pdf": {
    formats: "Markdown",
    limit: `${formatBytes(LIMITS.textBytes)} of text`,
    title: "Turn a Markdown file into a formatted PDF",
    privacy,
    steps: ["Drop a Markdown file on the page, or paste your text.", "Choose the page size, the font and the letter size.", "Select Make PDF, look at the pages and download it."],
    faqs: [
      UPLOADED,
      { q: "What is formatted?", a: "Headings, bold and italic, lists and task lists, tables, quotes, code, lines and links. Headings also become bookmarks, so readers can jump to them, and links to a heading work inside the PDF." },
      { q: "What about pictures?", a: "They aren't in a Markdown file, only their address is, and this tool never loads anything from other websites. The PDF shows the description of the picture in its place." },
      { q: "Does it work with Bangla?", a: "Yes. Bangla letters and conjuncts come out right, and the words in the PDF can be searched and copied." },
      { q: "Is HTML inside the Markdown kept?", a: "Only its words. The tags, and what they do to the layout, are left out. Formulas and diagrams show as the text you wrote." },
      FREE,
    ],
    related: ["pdf-to-markdown", "text-to-pdf", "add-page-numbers"],
  },
  "pdf-to-markdown": {
    ...onePdf,
    title: "Convert a PDF to Markdown, with headings, lists and tables",
    privacy,
    steps: [CHOOSE, "Keep all pages, or choose the ones you need. Say whether you want the pictures too.", "Select Convert to Markdown, check the preview, then copy the text or download the file."],
    faqs: [
      UPLOADED,
      { q: "What is Markdown for?", a: "It's plain text with a few signs for headings, lists, links and tables. Notes apps, websites, GitHub and AI assistants read it well." },
      { q: "How does it know what's a heading?", a: "A PDF usually doesn't say. The tool compares the size and thickness of the letters with the rest of the text. That's right most of the time, but check long documents." },
      { q: "Does it work with scans?", a: "Not directly, because a scan is a picture. Read it with OCR PDF first, then convert the new file." },
      { q: "Does it work with Bangla?", a: "Yes, when the PDF uses a Unicode font. Old fonts such as SutonnyMJ store other letters, and the tool tells you when it finds that." },
      LOCKED,
    ],
    related: ["pdf-to-text", "pdf-to-html", "markdown-to-pdf"],
  },
  "pdf-to-html": {
    ...onePdf,
    title: "Turn a PDF into a web page that fits any screen",
    privacy,
    steps: [CHOOSE, "Keep all pages, or choose the ones you need.", "Select Convert to HTML, look at the preview, then download the page."],
    faqs: [
      UPLOADED,
      { q: "Does the web page look like the PDF?", a: "No. The text, headings, lists, tables, links and pictures are the same, but they flow like a normal web page, so they're easy to read on a phone. Columns, colors and exact places aren't kept." },
      { q: "Is it one file?", a: "Yes. The pictures are inside the page, so you can send or publish it as it is." },
      { q: "Why is a chart missing?", a: "Charts are often drawn with lines instead of being a picture, and those can't be moved to a web page here. PDF to PNG saves them as part of the whole page." },
      LOCKED,
    ],
    related: ["pdf-to-markdown", "pdf-to-epub", "pdf-to-text"],
  },
  "pdf-to-epub": {
    ...onePdf,
    title: "Turn a PDF into an e-book for your phone or reader",
    privacy,
    steps: [CHOOSE, "Keep all pages, or leave out the ones you don't need, such as the cover.", "Select Convert to EPUB, look at the preview, then download the e-book and open it in your reading app."],
    faqs: [
      UPLOADED,
      { q: "Why is an e-book easier to read than a PDF?", a: "Its text flows to fit the screen, and you can choose how large the letters are. A PDF always keeps the size of its paper." },
      { q: "Can I read it on a Kindle?", a: "Yes. Amazon's Send to Kindle accepts EPUB files. Apple Books, Google Play Books and most other apps open them directly." },
      { q: "Which PDFs work best?", a: "Books, reports and articles with mostly text. Forms, slides and magazines depend on their layout, so they lose a lot." },
      { q: "Where do the chapters come from?", a: "From the headings that the tool finds by their size. If there are none, the book is one long chapter." },
      LOCKED,
    ],
    related: ["pdf-to-html", "pdf-to-text", "ocr-pdf"],
  },
  "pdf-to-json": {
    ...onePdf,
    title: "Get the content of a PDF as JSON for your own programs",
    privacy,
    steps: [CHOOSE, "Keep all pages, or choose the ones you need.", "Select Convert to JSON, then copy it or download the file."],
    faqs: [
      UPLOADED,
      { q: "What's in the JSON?", a: "For each page: its size, and its headings, paragraphs, list items, tables and pictures in reading order. Each has its text, its links and its place on the page, in points from the top left corner." },
      { q: "Are the pictures in it?", a: "Only where they are and how large. Extract Images saves the pictures themselves." },
      { q: "Can it pull out things like an invoice number?", a: "It gives you all of the text with its place, but doesn't know what the words mean. Your own program has to look for what you need." },
      LOCKED,
    ],
    related: ["pdf-to-csv", "pdf-to-text", "extract-pdf-tables"],
  },
  "pdf-to-csv": {
    ...onePdf,
    title: "Save the tables of a PDF as CSV files",
    privacy,
    steps: [CHOOSE, "Keep all pages, or choose the ones with tables.", "Select Convert to CSV, compare the tables with the page, then download them."],
    faqs: [
      UPLOADED,
      { q: "What if there are several tables?", a: "Each becomes its own file, and you can download them together as a ZIP. A table that goes on over the next page stays one table." },
      { q: "Why does Bangla text look wrong in Excel?", a: "It shouldn't: the file starts with a mark that tells Excel which letters it uses. If it does, open Excel first and choose Data, then From Text/CSV." },
      { q: "Why is there an apostrophe in front of some cells?", a: "Excel would run text that starts with = or @ as a formula. The apostrophe stops that, because you can't know who wrote the document." },
      { q: "Does it work with scans?", a: "Not directly. Read the scan with OCR PDF first, then try the new file here. Check the result, because small errors in numbers are easy to miss." },
      LOCKED,
    ],
    related: ["extract-pdf-tables", "pdf-to-json", "pdf-to-text"],
  },
  "extract-pdf-tables": {
    ...onePdf,
    title: "Copy the tables in a PDF to Excel or CSV",
    privacy,
    steps: [CHOOSE, "Choose the pages with tables, and Excel or CSV.", "Select Get tables, compare each one with the page, then download the file."],
    faqs: [
      UPLOADED,
      { q: "Can I add up the numbers?", a: "Yes. In the Excel file, amounts are real numbers, also when they're written in Bangla digits or like 12,34,567. Phone and account numbers stay as text, so they don't lose a zero at the start." },
      { q: "Which tables does it find?", a: "Tables with lines, and text that stands in clear columns without lines. A table that's a picture isn't found." },
      { q: "A table came out wrong. What can I do?", a: "Tables without lines and with uneven columns are hard to read. Compare the result with the page before you use the numbers, and correct it in Excel." },
      LOCKED,
    ],
    related: ["pdf-to-csv", "pdf-to-json", "ocr-pdf"],
  },
};

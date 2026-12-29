# Technical architecture

## Today

```
Browser ── pages ───────────── Next.js (frontend/)
   │                               │
   │                               └── /api/v1/* is passed on ── FastAPI (backend/) ── one program for each file
   └── The work of all 71 tools can happen here: @cantoo/pdf-lib (read, write), PDF.js (previews, page images), Tesseract (reading scans), and Python with PDFium (PDFs and scans to Office)
```

Three tools use the server: Word, Excel and PowerPoint to PDF. Without one, they work in the browser.

| Part | Choice | Why |
|---|---|---|
| Site | Next.js 16, React 19, TypeScript | As the brief asks. Every page is prerendered. |
| Styling | Tailwind CSS 4 | Tokens are in `app/globals.css` |
| PDF editing | `@cantoo/pdf-lib` (MIT) | Maintained fork; the original's last release was in 2021 |
| PDF previews | `pdfjs-dist` (Apache-2.0) | Served from our own address by `scripts/copy-assets.mjs` |
| Drag and drop | `@dnd-kit/core`, `@dnd-kit/sortable` (MIT) | The browser's own drag and drop doesn't work by touch |
| Bangla letters | Noto Sans Bengali through `@fontsource/noto-sans-bengali` (OFL-1.1) | Watermarks and page numbers look the same on every device. The licence allows commercial use |
| Fonts in the editor | Arimo, Carlito, Tinos, Cousine, Noto Sans and Serif Bengali through `@expo-google-fonts/*` (MIT and OFL-1.1) | The first four take exactly the same room as Arial, Calibri, Times New Roman and Courier New. The licences allow putting them in a PDF. `scripts/copy-assets.mjs` serves them from our own address, with their licences |
| Shaping text | `harfbuzzjs` (MIT) | Puts Bangla letters in the right shapes and places, and stores only the letters used. The same engine as in Chrome |
| ZIP files | `fflate` (MIT) | Small, and loaded only when needed |
| Optimize for Web, and packing in Compress PDF | qpdf 12 through `@neslinesli93/qpdf-wasm` (ISC; qpdf itself is Apache-2.0) | Putting a file in web order and packing it tightly are well-known jobs of qpdf. It runs in a worker, from our own address |
| PDF to Word, Excel and PowerPoint in the browser | Python 3.14 through `pyodide` (MPL-2.0), with pypdfium2, Pillow (MIT-CMU), lxml (BSD-3-Clause), and python-docx, openpyxl and python-pptx (MIT) | It runs the same program as our server, so there's one engine to keep. See below |
| Checking signatures | `pkijs` and `asn1js` (BSD-3-Clause) | They read the certificates. The sums themselves are done by the browser's own encryption |
| Numbers in Excel to PDF | `numfmt` (MIT, no other packages) | Writes numbers and dates the way Excel's formats say, including fractions, conditions and Bangla month names |
| Reading Markdown | `marked` (MIT) | Small and widely used. We only use its reader, never its HTML |
| Server | FastAPI (MIT) on Python 3.12 | As the brief asks |
| Compression on the server | pikepdf (MPL-2.0), Pillow (MIT-CMU) | Reads and writes the PDF, and makes its pictures smaller. For the planned API only: the site does this in the browser |
| PDF to Office | Our own layout engine on pypdfium2, with python-docx, openpyxl and python-pptx (MIT) to write the files | The ready-made choices are under the AGPL, cost money, or did much worse on our samples. See below |
| Office files | LibreOffice 24.2 (MPL-2.0) | Free, reads all six Office formats, and Ubuntu supplies it with security updates |
| Reading scans in the browser | Tesseract 5 through `tesseract.js` 7 (Apache-2.0), with Bangla and English data from `@tesseract.js-data/*` (packages MIT, data Apache-2.0). Scanned PDF to Word and Excel use Ubuntu's English data instead (`assets/`, Apache-2.0) | The file stays on the device, and it costs us nothing. `scripts/copy-assets.mjs` serves all parts from our own address, with their licences. See below |
| Reading scans on the server | Tesseract 5.3 with its Bangla and English data (Apache-2.0) | For the planned API only. Free, reads Bangla well, needs no graphics card, and Ubuntu supplies it |
| Fonts on the server | Liberation, Carlito, Noto (OFL-1.1), Caladea (Apache-2.0) | Liberation, Carlito and Caladea stand in for Arial, Times New Roman, Courier New, Calibri and Cambria at exactly the same size. Noto covers Bangla and most other scripts |
| Color check | pypdfium2 (BSD-3-Clause / Apache-2.0) | Draws pages before and after, the way Chrome does |
| Tests | Playwright, pytest | Run real files through the production build and the server |

### Folders in `frontend/`

| Folder | Contents |
|---|---|
| `app/` | Pages |
| `components/ui/` | Design system: every shared part, such as buttons, cards and the drop area |
| `components/tools/` | One component per kind of tool, plus the parts they share |
| `lib/tools.ts` | Tool catalogue: names, addresses, categories |
| `lib/live-tools.ts` | Page content for tools that work. Being listed here is what makes a tool live |
| `lib/pdf/` | PDF operations, with no interface code |
| `bangla/` | The Bangla texts. See [The site in Bangla](#the-site-in-bangla) |
| `scripts/` | What runs while the site is built |
| `tests/` | Automated tests |

### Adding a tool

1. Write the operation in `lib/pdf/`. Open files with `openPdf`, which handles damaged and locked files. Finish with `savePdf`, which checks the output. Copy pages with `copyPages` from `lib/pdf/copy-pages.ts`, never pdf-lib's own (see below).
2. Write its interface in `components/tools/` from the shared parts: `SinglePdf` or `useFileList` to choose files, `PageGrid` for pages, `useJob` and `JobView` for progress, cancelling and downloads. Import `lib/pdf` with `await import(...)` so the 600 KB library loads only when needed.
3. Add its page content to `lib/live-tools.ts`. That turns on its page, badge, sitemap entry and search listing.
4. Add the component to `WORKSPACES` in `app/tools/[slug]/page.tsx`.
5. Give its texts their Bangla. `node scripts/bangla.cjs` lists what's missing.
6. Test it with real files, including a damaged and a locked one. Import `test` from `tests/fixtures.ts`, which fails if anything leaves the page.

### Which browsers work, and what happens while a page loads

- **Browsers from early 2024 or later:** Chrome 119, Safari and iOS 17.4, Firefox 122. PDF.js sets this limit. We use its `legacy` build (`resolveAlias` in `next.config.ts`, and `scripts/copy-assets.mjs`), because the usual one needs a browser from 2026 and stops without a message in others. In an older browser, tools say that it's too old (`lib/pdf/error.ts`).
- **A press before the code has loaded** is kept and repeated when the page is ready (`components/start-up.tsx`). The drop area is a `<label>`, so choosing files needs no code at all, and files chosen early are picked up later.
- **Code that doesn't arrive** makes the page load itself again, once. If that doesn't help, a message says that the buttons don't work and what to do. The files of an old version are gone as soon as a new one is published, so a page that stayed open can miss some too. Tools then ask for a reload instead of blaming the file.
- **Tool cards don't fetch their page in advance,** because the homepage has 80. They show a turning circle from the press until the page is there.

### Why we don't use pdf-lib's `copyPages`

It follows links from page to page. A page that was left out stayed hidden in the new file, and links between pages pointed at hidden copies. Documents that share one list of pictures between all pages, or group form fields, leaked removed content the same way. `lib/pdf/copy-pages.ts` fixes all of these, and `tests/pages.spec.ts` proves it.

When every page is kept, `arrangePages` edits the original document instead, so bookmarks and form fields survive.

### Other corrections to pdf-lib

- **Locked files** (`lib/pdf/decrypt-fix.ts`). pdf-lib 2.11.1 decrypts parts of a file that are never encrypted, and doesn't escape decrypted text. Unlocked files lost their title, still said they were encrypted, or broke. `openPdf` also tries a password with letters such as ক a second way, for older kinds of protection. Remove the correction when `tests/security.spec.ts` passes without it.
- **Marks on pages** (`lib/pdf/stamp.ts`). pdf-lib's own `drawText` and `drawImage` copy shared lists of fonts and pictures into every page. Numbering a 600-page file made it 11.3 MB instead of 0.6 MB, so marks are written directly.
- **Bangla text** in watermarks is drawn by the browser and placed as a picture, because pdf-lib can't position Bangla letters correctly. The editor, page numbers, headers, footers and stamps are real text instead, written with `lib/pdf/typeset.ts`. Watermarks could move to that later.

## The editor

PDF Editor and Annotate PDF are one workspace. In the first, additions become part of the page. In the second, they're standard PDF comments that other apps can list and remove.

| File | What it does |
|---|---|
| `lib/editor.ts` | What can be on a page, and its geometry |
| `lib/editing-state.ts` | Steps, undo and redo, without any interface |
| `lib/type.ts` | Places letters. The screen and the file both use it, so they agree |
| `lib/pdf/read-page.ts` | Finds the lines on a page, with the font, size, color and place of each letter |
| `lib/pdf/paragraphs.ts` | Joins lines into paragraphs, with their alignment and line spacing |
| `lib/pdf/page-pictures.ts` | Finds the pictures and everything else that's drawn on a page. Moves, resizes, replaces or removes pictures, and moves what's under a paragraph |
| `lib/flow.ts` | Works out what's under a paragraph, and how far it moves |
| `lib/pdf/bangla.ts` | Puts Bangla letters in spoken order, and notices when a PDF holds the wrong ones |
| `lib/pdf/content.ts` | Finds and removes text commands in a page's contents |
| `lib/pdf/typeset.ts` | Writes our own fonts into a PDF, with only the letters used |
| `lib/pdf/edit.ts` | Puts everything together and saves |
| `components/tools/editor/` | The workspace. `stage.tsx` is the window with the pages, `use-draft.ts` the steps, selection and keys, and `sheet-view.tsx` one page. The form tools use them too |

### How words that are in the PDF are changed

1. `read-page.ts` follows the page's drawing commands and joins letters into lines. It remembers which command wrote which letter.
2. A line is offered only if every part can be written again exactly: known letters, one solid color, a font we understand, and commands that write nothing else. If not, the editor says that the words can't be changed.
3. On a change, the old commands are taken out and leave a gap of the same width, so nothing else moves.
4. The new line uses the PDF's own font, with the letters it has anywhere in the file. What wasn't changed keeps its exact spacing. If a letter is missing, or Bangla changes in the middle of a word, the whole line switches to our nearest font and the editor says so. Bangla words are also stored as plain text next to their shapes ("ActualText"), so that other apps can search them.
5. A font's own list ("ToUnicode") says what its letters mean. PDF.js guesses where the list says nothing, and in a font with only some letters of Bangla the guess is often wrong. So those letters are never used for new words.

Two libraries read the same page here: PDF.js says how it looks, and our own code changes the commands. If they don't agree on the number and the letters of the commands, no line is offered.

Lines that belong together open as one paragraph. While it's typed in, `lib/type.ts` breaks the rows again. Rows that weren't changed keep their exact spacing.

### How the page makes room for a longer paragraph

- When a paragraph is opened, `under` in `lib/flow.ts` finds what's below it: commands that write text, drawn parts, pictures, and frames that have to get longer. It leaves out other columns, page numbers and footers, and counts how much room there is above those. That list stays with the paragraph as its `flow`.
- How far things move isn't stored. `spread` in `lib/spread.ts` works it out from how high the paragraphs of a page are now, so undo and shorter text need nothing extra. A paragraph that was dragged away moves nothing.
- `changeContents` changes the page: text gets another height above its line (`Ts`), and drawings and clips a matrix before them and its opposite after them. Links, form fields and comments get new places. The bytes of everything else stay as they are.
- What was added in the editor, or changed below, moves in the same step (`flowing`).

### How text goes on to the next page

- `lib/body.ts` divides a page into bands: rows, pictures and tables that only move together. By comparing the two pages before and after, it cuts off the header, the footer, page numbers, footnotes and watermarks. What's left is the body. It also decides whether a page goes on where the one before it ends: that one has to be full.
- A page and those after it count as one long strip. Something of page 3 that doesn't fit keeps belonging to page 3, but gets a place further down than the page is high. So nothing changes its page in the document, and shorter text brings it back.
- `spread` puts each band in the first place where it fits. What's left goes on into the next page (`rest`), or on to pages that are added (`added`). Those follow from the text: they aren't in the document until it's saved, and they can't be moved or deleted.
- `layersOf` tells which parts of which pages a page shows, and `itemsOf` which items. The screen, the small pictures, the search and the saved file all use these two.
- `changeContents` writes what goes on to another page into that page, with its own list of fonts and pictures. Pages are done from the last to the first, because a page is still needed whole when the next one takes something from it.
- Pages are read only when text gets there (`waits`), and more at a time the further it goes (`readOn`).
- Paragraphs that were opened, and things that were added, remember how far they went along (`went`). When someone puts something where no text goes, it stays there (`later`).
- Rows can break at other places when a font arrives. Then `learn` puts everything in its new place, also in the steps for undo. Because each item knows how far it went, this doesn't depend on how the page looked before.

### How pictures that are in the PDF are changed

- `page-pictures.ts` follows the drawing commands and numbers the pictures in the order they're drawn. The number is what a change refers to, because a picture has no other name that's its own.
- A moved or resized picture stays where it is in the commands, with one more matrix around the block that paints only that picture. So what's in front of it and behind it stays the same.
- A deleted picture's block goes, but not the marks around it, which describe the page to screen readers. Names that no command uses anymore leave the page's list, and data that nothing uses leaves the file.
- The page on the screen is drawn from the same changed commands that are saved. While something is dragged, a copy of that part of the page follows the pointer.

### What's selected

- Something of the PDF that was only chosen is in `pending`, and isn't part of the document until it changes. So choosing never makes a step or marks the file as changed.
- `selected` is set when exactly one thing is chosen, and `group` when there are more, always on one page. Redact, Links and the form tools know only `selected`: the page view offers groups only where it's given `several`.

`harfbuzzjs` can't go through Next.js's bundler, so the browser loads it from `/harfbuzz/` when it's first needed.

## Forms

Fill PDF Form, Create Fillable PDF and Detect Form Fields work in the browser. The last two are one workspace; the second also looks for blanks right away.

| File | What it does |
|---|---|
| `lib/form.ts` | What a field is, its names and choices, and how an answer is laid out. The screen and the file both use it |
| `lib/pdf/form.ts` | Reads the fields of a PDF, writes answers, draws them, and makes them part of the page |
| `lib/pdf/build-form.ts` | Adds, changes and removes fields |
| `lib/blanks.ts` | Finds blanks on a page |
| `lib/labels.ts` | Names a field after the words beside it |
| `lib/templates.ts` | Keeps sets of fields in the browser, and fits them to other pages |
| `components/tools/forms/` | The two workspaces |

- **Never call pdf-lib's `getForm()` on a document that will be saved.** It draws every field again in Helvetica, which fails for Bangla and changes how other people's forms look. Our code changes only the fields that someone changed.
- **Pages are drawn from a copy without fields,** with real input boxes on top. PDF.js draws tick marks in empty boxes otherwise.
- **After saving, the file is opened again.** Every answer, and the name, kind and place of every field, must be there. If not, there's no download.
- **What was replaced is deleted.** `dropUnused` in `lib/pdf/document.ts` removes everything that nothing refers to, so old answers don't stay hidden in the file. So does the second copy of a form in Adobe's XFA format, which would show the old answers.
- Forms that exist only as XFA can't be opened by anything but Adobe's apps. The tools say so.

### How blanks are found

`blanks.ts` looks at a picture of the page, so it works for scans too. It has no AI and sends nothing anywhere.

1. Closed shapes: boxes, table cells, small squares to tick, circles to choose from, and rows of small boxes for one letter each. Only empty ones count.
2. Cells with their question inside: the answer goes below it, or after the colon.
3. Lines, dots and underscores with room above them. Borders, underlined words, footnote lines and tables of contents are left out, by what's around them.
4. The words beside, above or below a blank give it its name. In a table, that's the row and the column. Names such as "Date of birth", "Signature", "তারিখ" and "স্বাক্ষর" also set the kind of field.

## Page tools

| File | What it does |
|---|---|
| `lib/pdf/page-text.ts` | Headers, footers and stamps, as real text in the editor's fonts |
| `lib/pdf/crop.ts`, `lib/margins.ts` | Crops pages, and finds the empty margins of a page from its picture |
| `lib/pdf/attachments.ts` | Lists, reads, adds and removes attached files |
| `lib/pdf/navigation.ts` | Reads and saves links and bookmarks |
| `lib/bookmarks.ts`, `lib/links.ts` | Moves bookmarks with everything that belongs to them, and checks typed addresses |
| `components/tools/links/` | The workspace for links and bookmarks. It uses the editor's window, steps and page view |

- **Everything is measured on the page as it's seen.** `viewOf` turns that into the page's own measures, so turned and cropped pages work without special cases.
- **Cropping only sets the crop box.** What's outside stays in the file, and the page and the result say so.
- **What wasn't changed isn't written again.** A link or bookmark that nobody touched keeps its exact settings, also when it does something we don't offer. A changed one keeps its color, notes and place in the reading order.
- **Attached files are listed in name order,** because PDF readers search that list by halves. They're also looked for on the pages, where a paperclip can hold one.

## Redact PDF

| File | What it does |
|---|---|
| `lib/pdf/redact.ts` | Makes the new file, and checks it before it's offered |
| `lib/covers.ts` | Boxes for words, and which words are covered here but not there |
| `components/tools/redact/` | The workspace. It uses the editor's window, steps, search and page view |

- **It keeps what's known to be safe, and nothing else.** A PDF can hold the same words in many places, so a list of what to delete is never complete. Instead, a covered page starts empty. It gets the size and direction of the old one, and a picture of what can be seen, at 300 dots per inch, with the black already drawn into it. No text layer goes along, because stored words can also stand under old black boxes.
- **The rest goes into a new document.** `copyPages` takes only what the other pages use. If it can't tell what they use, every page becomes a picture.
- **The result is opened again before it's offered.** A covered page with any text or annotation left on it is an error, not a download.
- **Search reads more here than in the editor.** `openForEditing` with `everything` adds form fields, comments, their authors and link addresses. `unclear` marks pages where words may be missed: no text, stored words of a scan, letters without a meaning, or a Bijoy font.
- **Answers in forms are drawn into the page first.** `keepAnswers` does this before any page is copied, for merging and splitting too. A field without its form is invisible in Chrome.
- **Hidden layers stay hidden.** `copyPages` takes the list of layers along, because without it readers show all of them.

## PDF to Text

It runs in the browser, on the same `readPage` that the editor and Redact PDF use, so Bangla is already right. `lib/pdf/to-text.ts` turns the letters into text:

1. Put the answers of a form after their labels. In the file they come last.
2. Join letters into lines, in the order of the file. A wide gap becomes a tab. Letters drawn twice to look bold count once, and letters outside the page don't count.
3. Turn Arabic and Hebrew around. They're usually stored from left to right, as they stand on the page.
4. Join lines into paragraphs, by the distance between them and by whether the next word would still have fitted.

**Why not on the server.** The layout engine behind PDF to Word finds more structure, but then every file would be uploaded and the tool would need hosting. On 73 documents, the order of the words agreed 0.83 with that engine and 0.80 with the program pdftotext. Those two agreed only 0.77 with each other (1 is the same). Text that we know letter by letter, five Bangla PDFs from Chrome and LibreOffice, came out exactly.

**Order.** We trust the order of the file. That's right for almost everything that Word, Chrome, LibreOffice and LaTeX make, columns too. Charts, some forms and some tables that were filled column by column come out in another order than you'd read them.

## Bijoy to Unicode

Fonts such as SutonnyMJ draw pieces of Bangla letters in place of English ones. The text is stored as it looks: ি, ে and ৈ stand before their letter, and the ref after it. Unicode stores it as it's spoken.

- **`lib/bijoy.ts` holds the tables and the order.** `readBijoy` takes one cluster at a time (signs before, first half, letter, rest, signs, marks) and puts it in Unicode order. A few codes have two meanings, such as a dash and ণ্ড. What stands around them decides. Each piece keeps its place in the old text, so that text spread over several runs in a Word file goes back to the right run.
- **`lib/bijoy-word.ts` changes a DOCX.** It works out the font of each run as Word does (defaults, table, paragraph and character style, the run itself, theme fonts) and reads a paragraph as a whole, because Word often cuts a word in two. It leaves every part of the file without old text as it was, byte for byte.
- **Word keeps separate values for Bangla.** Its size, bold and italic come from `szCs`, `bCs` and `iCs`, and its font from `cs`. So those get the values of the old text. Otherwise all text would fall back to size 10.
- **Own tables, no library.** The open converters we found are for whole texts and lose the places of the letters.

## Signing, checking and repairing

- **Sign PDF** puts a picture of a signature on the page with the editor (`components/tools/editor/`). It isn't a digital signature, and the page says so.
- **Validate Signatures** (`lib/pdf/signatures.ts`) reads each signature from the gap that its own byte range leaves, works out the sum of the rest again, and lets `pkijs` compare. If the range has more than one gap, or the gap holds anything but the signature, it isn't checked. It has no list of trusted issuers, so it never says that a person is who they claim to be.
- **Repair PDF** (`lib/pdf/repair.ts`) looks for what's wrong with the start, the end, the index and each stream. Only when something is, it keeps the parts of the file that are whole, builds the index and the list of pages again, and draws every page to find empty ones.
- **Optimize for Web** (`lib/pdf/web.ts`) gives the file to qpdf in a worker. This build of qpdf can't mend anything, so when it refuses a file, it gets a copy that pdf-lib wrote.

## Getting the content out

`lib/pdf/structure.ts` turns the pages into headings, paragraphs, lists, tables and pictures, on top of what PDF to Text uses. `lib/pdf/write-out.ts` and `write-excel.ts` write Markdown, HTML, EPUB, JSON, CSV and Excel from that, so all of them agree. `lib/pdf/tables.ts` finds tables by their lines, or by columns of words that line up.

## Comparing two versions

`lib/pdf/compare.ts` reads the words of both files in order, and `lib/diff.ts` finds the changes. Long texts are first tied together at groups of three words that both have only once. The changes go into the newer file as comments, through the same code as in the editor. Pages whose words are the same, in the same places, are also compared as pictures.

## Text and Markdown to PDF

`lib/pdf/compose.ts` places text on pages itself: rows, lists, tables that go on over several pages, quotes and code. It writes with the editor's fonts and shaping, so Bangla is real text. Nothing is loaded from other addresses, so pictures in Markdown show as their description. Letters that no font has, such as emoji, become small pictures. That's now so in the editor and in forms too, where the whole row used to become one picture.

## HTML to PDF

The browser does the layout, and we read where everything went:

1. **`lib/web-page.ts` opens the file.** A page saved as one file (MHTML) is an email with parts. Its styles and pictures are put where the page asks for them, as `data:` addresses.
2. **`lib/page-reader.ts` lays it out** in a hidden frame as wide as the paper. Before that, everything that could run or load something is taken out. The frame has a `sandbox` without scripts, and its own content security policy that allows only `data:` pictures and our own fonts. That matters on GitHub Pages, which can't send such rules itself.
3. **It gets ready for paper:** rules for printing apply, our fonts replace the page's, areas that scroll open up, and text that styles add becomes text of the page. Rows get a fixed height, because a letter from a second font, such as ৳, would make its row higher than the others.
4. **It's read:** each row of text with its place, boxes, lines, pictures, links, headings, and what shouldn't be cut in two. Things are drawn in the order that CSS sets, and the words come last, in reading order, unless something covers them.
5. **`lib/pdf/from-html.ts` writes the PDF.** It looks for the lowest place on each page that cuts nothing, and writes the words with `typeset.ts`.

**Checked against the frame:** a picture of the frame and one of the PDF were laid over each other. The rows and boxes were at the same places.

**Why not a ready-made library?** As far as we know, those that work in the browser put a picture of the page in the PDF, so its words can't be searched, or can't shape Bangla.

**In the Bangla build,** words such as "Top" and "Left" in this code are parts of style names and must stay English. They're listed in `bangla/only-in.json`, and a test compares the PDFs of both sites.

## Word to PDF in the browser

This runs when the site is built without a server. It uses the reader and the writer of HTML to PDF:

1. **`lib/word.ts` turns the DOCX into HTML.** It works out the styles, numbering, fields, tables, notes and sections, with `word-shapes.ts` for pictures and shapes and `word-math.ts` for formulas. Each section, header, footer and note is a part of its own.
2. **One hidden frame lays all of it out** in one long column, so that every height is known. Then tabs get their widths.
3. **`lib/pdf/from-word.ts` cuts pages.** It fills pages and columns from top to bottom, keeps room for the notes that belong to the text on the page, gives columns the same height where a section ends, and repeats the headings of tables.
4. **A second frame lays out what surrounds the text on each page:** headers and footers with their numbers, watermarks, borders, and pictures with a place of their own.
5. **`lib/pdf/paint.ts` writes both,** as it does for web pages.

**Rules that aren't obvious,** found by comparing with LibreOffice:

- Between two paragraphs, only the larger of the two spaces counts, unless the file has `doNotUseHTMLParagraphAutoSpacing`.
- The space above a paragraph is dropped at the top of a page or column, and so is the extra space above the letters of wide rows.
- Letters aren't moved closer or joined unless the file asks for it, so the writer turns that off (`plain`).
- The height of a row comes from the font that the file names, not from the one that replaces it (`ROWS` in `word.ts`).

## Excel to PDF in the browser

This runs when the site is built without a server. It shares the opening of the file (`lib/office-file.ts`), the fonts, the shapes and the writer with Word to PDF:

1. **`lib/excel.ts` reads the XLSX:** cells, sizes of rows and columns, page setup, print areas, links and drawings. `lib/excel-looks.ts` works out how each cell looks, from styles, themes, table styles and rules (conditional formatting).
2. **`lib/pdf/from-excel.ts` cuts pages** the way Excel does: at the edge of the paper, at breaks that someone added, with repeated rows and columns, or made smaller to fit. Pages without anything on them are left out.
3. **It places the texts itself,** without laying out a web page, because a sheet can have a million cells. Only drawings go through the hidden frame that Word to PDF uses.
4. **`lib/pdf/paint.ts` writes it all,** as for web pages.

**Rules that aren't obvious:**

- The width of a column counts digits of the usual font, rounded to whole pixels, plus 5 pixels. LibreOffice makes them a few percent wider, so it can need more pages.
- Text goes on over the next cells as long as they're empty. Numbers never do: without a format they lose digits, others get smaller, down to half, and then become "###".
- Excel saves the height of each row. Our fonts can need one more line than the ones in the file, so wrapped text may get up to 30% smaller to stay in its cell. Rows without a height, in files from other programs, get as high as their text.
- Two cells share the line between them, and the thicker one wins.
- Results of formulas come from the file. Nothing is calculated, and the page says so when a result is missing.

**In the Bangla build,** "Header" and "Footer" in `lib/excel.ts` are parts of the file format. They're in `bangla/only-in.json`. Names that go to `kid`, `kids` and `within` are never translated.

## PowerPoint to PDF in the browser

This runs when the site is built without a server. It shares the opening of the file, the fonts, the colors and the writer with Word and Excel to PDF:

1. **`lib/powerpoint.ts` reads the PPTX:** for each slide, a list of things with a box, what they're filled with, their line and their text. What a shape doesn't say itself comes from the same placeholder in the layout, then from the master, then from the theme.
2. **`lib/office-outlines.ts` draws the ready-made shapes** (arrows, stars, callouts and so on, about 180 kinds) with the handles that change them, and shapes that someone drew freely. Word and Excel to PDF use it too.
3. **One hidden frame lays out all texts** of all slides, one below the other, as for Word files. Tables are texts too.
4. **`lib/pdf/from-powerpoint.ts` writes the pages.** Shapes become real lines and areas of the PDF, so they're sharp at any size. Texts are put on top at their place, turned if they have to be.

**Rules that aren't obvious,** found by comparing with LibreOffice:

- A shape in a group is first placed in the group, then stretched, mirrored and turned with it. Mirrored shapes keep their text readable.
- PowerPoint puts all space between rows above the letters, and browsers put half of it below. So each paragraph is moved by the difference.
- Space given as a percentage counts from 1.2 times the size of the letters.
- Hidden slides aren't in the PDF, but they count in the numbers on the slides.
- The table styles that PowerPoint offers aren't in the file. `usualTable` knows the most common ones. A table in another ready-made style comes out without its colors when the file doesn't have the style.

## Charts from Word, Excel and PowerPoint in the browser

All three programs store a chart in the same way, so one piece of code draws it for all three tools:

1. **`lib/office-chart.ts` reads the chart and draws it** as lines, areas and texts, each with its place. `chartIn` finds the chart in the file. `drawSparkline` draws the small charts in Excel cells.
2. **`lib/chart-math.ts` has the numbers behind it:** round steps for an axis, dates, curves and trend lines. `lib/number-format.ts` writes numbers as the format in the file says, for cells and charts.
3. **Each tool puts the result on its page.** PowerPoint to PDF adds the parts to the slide like shapes. Word and Excel to PDF put them into the hidden frame as an SVG (`data-office-chart`), and `lib/page-reader.ts` hands its paths to the writer as they are.

**Rules that aren't obvious:**

- The numbers come from the copy that the chart keeps. Files from other programs often have none, and then an Excel chart reads the cells.
- An axis starts at zero, unless all values are close to each other: less than a sixth of the largest apart.
- Labels that don't fit next to each other are first broken into rows. If a word is still too wide, some of the short ones are left out, and long ones are turned.
- A chart that can't be drawn counts as left out, and the result page says so: surfaces, the new kinds of Office 2016 (maps, waterfalls and so on), and anything that fails. PowerPoint and Word store a picture of the new kinds, and that's used when it's there.
- Numbers from a file are limited before they're used, because one wrong step on an axis could keep the browser busy forever. Very long paths are split, because PDF readers get slow with them.

**In the Bangla build,** words that Office adds to a chart, such as "Chart Title" and "Thousands", stay English. They belong to the document. They're in `bangla/same.json`.

## Browser or server?

The brief describes sending every file to a server. It also says to use that design only where appropriate, so work is split:

| | Browser | Server |
|---|---|---|
| Used for | Page-level work, copying text, OCR, compression, PDFs and scans to Office, Office files to PDF when there's no server | Office files to PDF. AI later |
| Privacy | The file never leaves the device | Uploaded, processed, deleted after use |
| Cost per use | None | Processing, storage, traffic |
| Usage limits | **Can't be enforced** | Enforced by the backend |

The last row matters for the business model. Anyone can bypass a limit that lives in the browser, so paid limits must attach to server tools.

**Decided on 26 December 2026:** browser tools are free and unlimited. Limits and payment apply only to tools that need a server. The numbers in `lib/limits.ts` protect the visitor's memory; they aren't plan limits.

## The server

```
Browser → site → FastAPI: checks size and type → waits for a free place → a program for this file → result → deleted
```

| File in `backend/app/` | What it does |
|---|---|
| `main.py` | Addresses, upload, error messages |
| `jobs.py` | Queue, one secret key for each job, cancelling, deleting |
| `sandbox.py` | Limits on time, memory and output, no network, and no other files, for the program that opens the file |
| `worker.py` | What those programs share: limits first, then the work, then one line of JSON |
| `compress.py`, `office.py`, `from_pdf.py`, `ocr.py`, `from_scan.py` | The work itself. Each runs as its own program, once for each file |
| `tess.py` | Straightens a scan and has Tesseract read it |
| `reader.py`, `scan.py`, `layout.py` | What's on a typed or a scanned page: letters, lines and pictures, then paragraphs, columns and tables |
| `word.py`, `excel.py`, `powerpoint.py` | Write each kind of file from that layout |
| `fonts.py` | Which fonts people have, what to use for others, and how wide text gets |
| `fonts.conf` | Which font stands in for one we don't have |
| `settings.py` | Every limit |

**This is simpler than the brief's stack, on purpose.** The brief lists Celery, Redis, PostgreSQL and S3 storage, and says to use them only where appropriate. Tools whose files live for a few minutes need none of them, and each would cost money and care every month. The queue is in memory and the files are on the server's disk.

| Add | When |
|---|---|
| Redis and Celery | One machine isn't enough, or a restart must not lose work |
| S3-compatible storage | Files must outlive a job, or there's more than one machine |
| PostgreSQL | Accounts, history or paid limits arrive (Phases 6 and 7) |

The addresses the browser uses don't change when that happens.

### How compression works

The site does this in the browser (`lib/pdf/compress.ts`). The server does it too (`compress.py`), for the planned API.

1. Find how large each picture is drawn on the pages, in every place it's used.
2. Shrink pictures that hold more detail than the chosen level needs, and save them as JPG. Keep the old one if the new one isn't smaller.
3. Drop unused objects and pack the rest tightly.
4. Draw pages from both files. If the colors differ, start again and leave the pictures alone.
5. For a size the visitor asked for, look for the gentlest setting that fits.

**Printer inks in a browser.** A browser can only save JPGs in red, green and blue. For a picture in printer inks (CMYK), each pair of inks is drawn in screen colors, which gives their exact amounts back, and `lib/jpeg.ts` writes a JPG with all four. So the picture keeps its own colors.

**Left as they are:** black-and-white pictures, pictures with a list of colors, and those that make one exact color see-through. JPG would blur them or change that color.

### How Office files become PDFs

1. Check what the file really is from its contents, not its name, and that it isn't locked or a disguised bomb.
2. Start LibreOffice in the file's own folder, with macros and links off, and tell it which format to read. It answers "done" even when it failed, so the program looks for the new file.
3. Add up the memory that the pictures need. If it's more than 40% of the limit, make the largest ones smaller first. In an old file (DOC, XLS, PPT) they can't be reached, so LibreOffice first saves a copy in its own format; the PDF is made from that copy only if its pictures had to shrink.
4. For "fit all columns", save the workbook in LibreOffice's own format first, set each sheet to one page wide, and convert that.
5. Open the PDF, count its pages and draw the first one.
6. Compare the fonts that the document names with the ones we have, and report the missing ones.

**Damaged, or out of memory?** LibreOffice gives the same answer for both. So a small process outside the fence (`watch_memory` in `sandbox.py`) notes how much memory it took: a damaged file stops at about a third of the limit, and one that ran out reaches at least 98% of it. From 90% the visitor reads "too complex", even if there is a PDF, because pictures can be missing from it. That can't show one large request that was refused: a file lost its picture at 52% of the limit. So LibreOffice also runs with `libmemusage.so`, a part of Ubuntu's C library that counts how often a program asked for memory and got none. Anything but 0 means "too complex" too, and so does a missing count.

**Pictures and memory.** LibreOffice keeps pictures open while it works, and leaves out those that don't fit without saying so. Its setting to move them to disk starts after 10 seconds, too late for most conversions, so ours starts at once. That's enough for most Word files, but not for grouped pictures. PowerPoint and Excel files also need the smaller pictures. A TIFF counts 5 bytes for each pixel, even in black and white, because LibreOffice opens it as if it had transparency.

**Why no picture may take more than 10% of the limit.** The check above sees everything from 90%. A single request for more than the last 10% can fail below that, and then nobody notices. So each picture is made smaller than 10%. One that can't be (damaged, of a rare kind, or inside a drawing such as EMF) stops the job with "too complex".

**Ended programs.** LibreOffice starts small helpers and doesn't wait for them. In a container, `tini` clears them away (see the `Dockerfile`). Without it they pile up until no program can start.

**Fonts decide the quality.** Without `fonts.conf`, a space after a Bangla word came from an Arabic font with tall lines, and a 415-page document became 633 pages. With it, 424. LibreOffice's setting to disable "active content" also removes every chart, so it stays off; the file fence and the missing network do that job instead.

### How a PDF becomes an Office file

A PDF holds letters and lines at fixed places. It doesn't say what's a paragraph, a table or a heading, so all of that is worked out from the positions, by rules. No AI is involved.

1. `reader.py` reads the letters with their fonts, colors and places, and all lines and pictures. It uses the real text behind the shapes ("ActualText") when the PDF has it, which is what makes Bangla readable.
2. It checks that the text makes sense. Pages with only wrong letters aren't converted into nonsense: they become pictures, or the tool stops and says why.
3. `layout.py` finds columns, tables with and without lines, drawings, pictures, paragraphs and lists.
4. One writer for each format puts that into real Word paragraphs, tables, headers and footers, Excel cells with real numbers and dates, or PowerPoint text boxes and tables.
5. LibreOffice draws the new file. That proves it opens, and gives the preview. A Word file that got more pages than the PDF is written again with slightly tighter lines.

**Why not a ready-made library?** pdf2docx is the best-known one. It's built on PyMuPDF, which is AGPL, and it did worse on the 69 sample PDFs that hold text:

| Word files, first six pages of each | Ours | pdf2docx |
|---|---|---|
| Words of the PDF that are in the Word file | 94% | 75% |
| Words that are there twice or don't belong | 2.5% | 6.6% |
| How alike the pages look, drawn by LibreOffice | 90% | 71% |

The missing 6% are mostly words inside drawings, which are kept as pictures.

#### PDF to Word, Excel and PowerPoint in the browser

`scripts/python-worker.js` starts Python in a worker and calls `backend/app/in_browser.py`. That uses the same `pages.py`, `reader.py`, `layout.py`, `word.py`, `excel.py` and `powerpoint.py` as our server.

- **Where the parts come from:** `scripts/copy-assets.mjs` takes Python from npm, and packs our own files. The nine Python packages aren't on npm, so it fetches them once from PyPI and jsDelivr when the site is built, and checks their fingerprints. Visitors get everything from our own address.
- **No preview.** LibreOffice makes it on the server, and it doesn't run in a browser.
- **Line height, in Word.** The server makes lines less high when the Word file gets more pages than the PDF. The browser can't count them, so lines are always 3% less high. On 69 PDFs, that gave the right number of pages in 68, and full height in 65.
- **Long documents.** Up to 1,000 pages at a time. PDFium keeps the pictures of an open page in memory, so `reader.py` has only one page open, and opens it again when a picture is taken from it. The layout remembers what's in a picture as places in the page's list of objects, because their addresses change. `word.py` stores pictures itself, because python-docx goes through all earlier ones for each new one.
- **Fonts to measure with:** the editor's own, which are as wide as those on the server. Python fetches each one when it's first needed. Cambria and Arial Narrow can't be measured, so lines in them keep ordinary spacing.
- **Chinese, Japanese and Korean fonts that aren't in the PDF:** PDFium asks the computer for them, and a browser has none. It then leaves out each letter that stands alone. So `in_browser.py` answers PDFium's question itself, and stops with a message when it's asked for one.

#### Scans to Word and Excel in the browser

The same worker also reads scans, with the same `tess.py` and `scan.py` as our server. `read_with` in `in_browser.py` replaces the two things that Python can't do there:

- **Starting Tesseract.** `scripts/python-worker.js` loads Tesseract beside Python and hands it one picture after the other. It doesn't go through `tesseract.js`, because Python has to wait for the answer.
- **Joining the letters of a Bangla word.** Python's picture library can't do that in a browser. So the browser's own canvas draws the word, to measure how large its letters are.

**English data:** these two tools take the faster kind from Ubuntu, kept in `frontend/assets/`, instead of the more exact kind that OCR PDF uses. The exact kind loses decimal points, which is worse in a table. On five pages with 1,540 numbers, the exact kind got 1,282 right and this one 1,369. In plain text that mixes Bangla and English, it makes more mistakes (3.7 wrong letters in 100 instead of 2.8), so OCR PDF keeps the exact kind.

| Compared on | In the browser | On the server |
|---|---|---|
| 74 PDFs from open-source projects, made to look scanned: words that are right | 18,829 of 23,012 | 18,823 |
| The same: numbers that are right | 3,597 of 4,257 | 3,606 |
| Bangla number tables, 132 numbers in each of six fonts: wrong ones | 61 of 792 | 97 |

### How scans are read

There are two programs with the same steps:

- **In the browser,** `lib/pdf/read-scan.ts` and `lib/scan-picture.ts` do this for OCR PDF, Bangla OCR and Image to Text. Photos become one A4 PDF first.
- **In Python,** `backend/app/tess.py` does steps 1 to 6 for Scanned PDF to Word and Excel, and `scan.py` finds the lines, pictures and tables. Both run in the browser, see "Scans to Word and Excel in the browser". On the server, `ocr.py` also makes a searchable PDF with them (`POST /v1/jobs/ocr-pdf`), but the site doesn't use that.

1. Look at each page. One that has usable text already is left alone, except a scan when the visitor asks to read it again. Text that's stored with wrong letters, or in an old Bijoy font, counts as unreadable: such a page is read by how it looks.
2. Draw the page at 200 dots per inch, in shades of gray, without its typed text.
3. Even out the light, so that shadows and gray paper don't hide the words.
4. Straighten the page, and turn it the right way up. The server asks Tesseract how the page lies. A browser can't, so it tries each way. When most words come out taller than wide, the page lies on its side, however sure Tesseract is of them.
5. Tesseract reads it. It gets only our picture, never the visitor's file. Two pages are read at a time, but one on phones, to save memory. In the browser, a page with fewer than 200 letters is read a second time without `pageseg_devanagari_split_strategy`. The exact Bangla data turns that on, and Tesseract then misses short lines on some pages. Turning it off for every page isn't better: mixed Bangla and English got 5.3 instead of 3.7 wrong letters in 100 in the scan tools.
6. In Python only: words that look English but that Tesseract doubts are read once more as Bangla. The second reading counts only if it's surer and holds nothing but Bangla.
7. The words go over the original page, invisible, each on its place. The page itself isn't touched. On a crooked page the words stand upright at their crooked places, because Chrome otherwise mixes up the lines when you copy them.
8. For the text, lines are joined into paragraphs by where they lie: the gap to the next line, and whether the next word would still have fitted.
9. Open the new PDF and check that the words are in it.

**Browser and server compared,** on the 26 test pages described below. The table shows how many of 100 letters came out wrong, with both languages on.

| | Bangla | Bangla with English | English | A page packed with small text |
|---|---|---|---|---|
| In the browser | 0.7 | 2.1 | 0.0 | 11 s, or 8 s each with two at a time |
| On the server | 1.1 | 4.4 | 0.0 | 3 s |

The browser makes fewer mistakes because its language data is the more exact kind. Ubuntu supplies the faster kind. The test pages, with about 500 letters each, took 1 to 2 seconds in the browser. The first time, it fetches 5.8 MB: the program (1.5), Bangla (1.4) and English (2.9). The numbers come from our cloud machine.

The server's own tests for `ocr.py` were run against the browser version too, and all that apply passed: crooked, sideways and upside-down pages, shadows, turned pages, old Bangla fonts, text from an earlier reading, blank and noisy pages. `frontend/tests/ocr.spec.ts` holds a shorter set.

**What we measured on the server.** We printed four Bangla and mixed texts in six Bangla fonts, and one English text in two, then made them look scanned. The table shows how many of 100 letters came out wrong.

| | Bangla | Bangla with English | English |
|---|---|---|---|
| Bangla and English together (the default) | 0.8 | 3.3 | 0.0 |
| Only Bangla | 0.5 | 42 | 90 |

The worst results came from one font, Ani: 7 in one Bangla text, and 11 in the mixed one.

| Choice | Why |
|---|---|
| 200 dots per inch, not 300 | 0.2 to 1.1 wrong letters in 100 instead of 0.4 to 1.8, and faster |
| Evening out the light | Without it, one page in our set came back empty |
| Straightening | A page tilted by 2° had 27 wrong letters in 100, by 4° 78. Straightened: 0 to 3, up to 8° |
| Tesseract's normal data, not the larger set | The larger one was no better here (1.1 to 1.6) |
| 50 and 80 as limits for how sure Tesseract is | Pages that were nonsense scored below 45, so below 50 a page counts as empty. Between 76 and 79 there were 4 to 9 wrong letters in 100. From 80 on, mostly fewer than 6. So below 80 the visitor is told that the page was hard to read |

**These are clean, printed pages that we made ourselves.** Real scans and phone photos will do worse. A published study of 216 real Bangla documents found 11.5 wrong letters in 100 for Tesseract and 9.0 for EasyOCR ([paper](https://arxiv.org/pdf/2612.02779)). We couldn't try PaddleOCR, EasyOCR or Surya here, because their data can't be downloaded from our development machine. If real documents turn out badly, compare those next. Only `read` in `tess.py`, `startReader` in `python-worker.js`, and `startReader` in `read-scan.ts`, would change.

### How a PDF becomes gray

`lib/pdf/grayscale.ts` changes the colors where they're stored, so text stays text and drawings stay sharp:

1. It goes through every page, with its patterns, drawings and comments, and collects each color and picture.
2. PDF.js draws a small patch of each color, and each picture. So the result is as light or dark as people see the original, whichever of the PDF's many color systems it uses.
3. Every color command becomes its gray one, and every picture a gray picture. `lib/jpeg.ts` writes gray JPGs, because browsers can only write color ones. It adds 0.2 of 255 shades of error on average.
4. The new pages are drawn and searched for color. A page that still shows some gets a layer that takes the color out while it's shown. If that doesn't help either, the result names the page.

### How pages get another size

`lib/pdf/page-size.ts` puts a scale and a shift in front of what's on the page, and moves everything that's measured separately with it: patterns, links, comments, form fields, and the places that links and bookmarks lead to. What was outside the visible part of the old page stays hidden.

### How a scan becomes a Word or Excel file

Nearly everything is shared with the two sections above. `tess.py` reads the pages. `scan.py` then describes each page the way `reader.py` describes a typed one, so `layout.py` and the writers don't know the difference.

What a typed PDF says and a scan doesn't, `scan.py` works out from the straightened picture:

1. **Lines:** long straight strokes. Dark ones always count. Pale ones count if they're darker than what's around them and cross others, as in a table; alone, they're usually the edge of something else. Strokes that belong to letters don't count, such as the bar on top of Bangla words.
2. **Font and size:** the letters are compared with four common fonts, and the size follows from how wide the words are. Sizes that are nearly the same become the same.
3. **Bold:** how thick the strokes are, compared with the rest of the page.
4. **Color:** the strongest color inside each word. One plain color behind words becomes the color of the cell.
5. **Pictures:** everything that's left over, except the shadow of the scanner: gray strips along the edge of the page, or a frame around it. Colored strips are printed, so they stay.

Tesseract often misses a digit that stands alone, such as a page number or a "1" in a narrow cell. So whatever is left over and has the size of a letter is read once more on its own, with the table lines wiped away. The answer counts only if it's a number.

**Nothing may disappear without a word.** A word is taken out of a picture only if it's written as text. English words that Tesseract is less than 40% sure of are wrong nine times out of ten, so they stay pictures, in Word and in the cells of Excel. Bangla ones are right about half the time, so they become text, and the page is named as hard to read.

Typed pages in the same file keep their own text, except when it's stored with wrong letters.

### Adding a tool that uses the server

1. Write the work in `backend/app/`, as a function that takes the input, output, options and page limit and returns a result. Hand it to `main` in `worker.py`.
2. Add its address in `main.py`, with a check of the first bytes, and call `receive`.
3. On the site, call `runOnServer` from `lib/server-job.ts`. It uploads, waits, downloads and deletes.
4. List its page under `SERVER_TOOLS` in `lib/live-tools.ts`, and name the tool on the privacy page.

### Why the site passes uploads on in its own code

Next.js can forward requests with a rewrite, but it cuts off uploads after 10 MB. `app/api/v1/[...path]/route.server.ts` sends the file on as it arrives, without keeping it in memory.

### The site without our server

When `API_URL` isn't set, `npm run build` makes plain files in `frontend/out/`, which a free host can hold. `next.config.ts` then leaves out every `*.server.ts` file, which is only the one above, and the three server tools are marked "Soon". Plain files can't send the security headers themselves, so `scripts/build.mjs` copies them to `out/_headers` for Cloudflare, and stops the build if they're missing. GitHub Pages can't send headers at all, so the content security policy is also written into each page.

The site can stand below the top of its address, as on GitHub Pages. The path comes from `NEXT_PUBLIC_SITE_URL`. Next.js adds it to links, and our own code adds `BASE_PATH` from `lib/site.ts` to files in `public/` and to the API. With `API_URL`, the site is built for Next.js's own server as before.

### The site in Bangla

The English texts stand in the code, and the Bangla ones in `frontend/bangla/`. `npm run build` (`scripts/build.mjs`) builds the same code twice. The Bangla build comes first, with `SITE_LANGUAGE=bn`. While it runs, `scripts/bangla.cjs` swaps each text for its Bangla one. Then the pages move below `/bn`, and both languages share the large files in `public/`. No visitor loads a word list, and the English code has no special calls in it.

| File in `bangla/` | What it holds |
|---|---|
| `site.json`, `shared.json`, `tools.json`, `work.json`, `pages.json` | The English text, then the Bangla one. `{0}`, `{1}` … stand for the code in between, and can move or be left out |
| `only-in.json` | Texts that need another word in one file. **Single words in `lib/pdf/` count only here**, because words such as "Title" are also names inside a PDF |
| `while-running.json` | What only comes together in the browser: the words that `plural()` counts, and the messages of our server. `lib/bangla.ts` looks them up |
| `same.json` | Texts that stay as they are, such as "PDF" |

- **After you add or change a text,** run `node scripts/bangla.cjs`. It lists what has no Bangla yet, and a test fails until the list is empty. A text without Bangla shows in English.
- **Numbers:** what stands between words gets Bangla digits by itself. For text put together elsewhere, use `digits()` from `lib/bangla.ts`. Fields accept both kinds of digits. What goes to a program, such as our server, must be in English digits (`pageList()` in `lib/pages.ts`).
- **Don't compare a text that people see** with another, or use it as a name in a PDF. Use a constant or a code for that.
- **File names of results** stay English, such as `report-merged.pdf`.

### Library licences (checked on PyPI, 26 December 2026)

| Library | Licence | Closed-source commercial use |
|---|---|---|
| **PyMuPDF** | AGPL-3.0 or paid | **Needs a paid licence, or publishing our source** |
| **Ghostscript** (not on PyPI) | AGPL or paid | **Same** |
| pypdf | BSD-3-Clause | Yes |
| pypdfium2 | BSD-3-Clause / Apache-2.0 | Yes |
| pikepdf (qpdf) | MPL-2.0 | Yes; share changes made to its own files |
| pdfplumber, python-docx, pdf2docx | MIT | Yes. pdf2docx is built on PyMuPDF, so **the AGPL question applies to it too** |
| Tesseract (from Ubuntu, not PyPI), PaddleOCR | Apache-2.0 | Yes |
| OCRmyPDF | MPL-2.0 | Yes, but check whether the setup calls Ghostscript |

In use, checked on 27 December 2026: `pyodide` (MPL-2.0; we don't change it), and with it Pillow (MIT-CMU), lxml (BSD-3-Clause), typing_extensions (PSF-2.0), openpyxl, et_xmlfile and python-pptx (MIT), and XlsxWriter (BSD-2-Clause). Their licences are inside the files we serve.

Also in use: pypdfium2 for reading and rendering, pikepdf for structure and compression, python-docx, openpyxl and python-pptx (all MIT) for writing Office files, and LibreOffice and Tesseract, which run as separate programs and aren't changed. PyMuPDF only if a licence is bought. This is an engineering reading, not legal advice.

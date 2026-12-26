# Project status

Last updated: 26 December 2026

| Phase | State |
|---|---|
| 0. Project audit | Done |
| 1. Design and foundation | Done |
| 2. Core PDF tools | Done. All 12 priority tools work; 23 tools live in all. Compress PDF needs hosting before the public can use it |
| 3 to 9 | Not started |

## Phase 0: audit

The repository held one commit with a one-line README. There was no frontend, backend, database, authentication, API, PDF code, deployment setup or dependency to review, so nothing could be reused, broken or replaced.

| Question | Finding |
|---|---|
| Technology in use | None. The stack in the brief can be adopted without a migration. |
| Working or broken features | None |
| Security concerns | The repository is **public**, so all code and planning documents are readable by anyone. It has no licence file. |
| Licensing risk | **PyMuPDF** (named in the brief) is AGPL-3.0 or paid commercial. Ghostscript is licensed the same way. Using either in a closed-source service needs a paid licence or publishing the service's source. See the alternatives in TECHNICAL_ARCHITECTURE.md. |

## Phase 1: what was built

- **Brand:** working name Potro (from পত্র, "leaf" or "document"), logo, colors, Geist type, Lucide icons. The name is set in `frontend/lib/site.ts`.
- **Design system:** all 20 component types from the brief. See them at `/design-system`.
- **Pages:** homepage (11 sections), tool directory with search and category filter, 10 category pages, 79 tool pages, pricing, privacy, developers, log in, 404 and error pages.
- **Merge PDF:** first real tool, and the pattern for the rest. Previews, drag or arrow-button ordering, limits, real progress, cancel, output check, download.
- **Search basics:** per-page titles, descriptions and canonical links, sitemap, robots.txt, structured data on live tools. Unfinished tool pages are kept out of search engines.
- **Database changes:** none. **APIs created:** none.

## Phase 2, part 1: page and image tools

- **Split PDF:** by page ranges, number of pages, or file size. Previews show which file each page goes to. Downloads one by one or as a ZIP.
- **Extract and Remove Pages:** click pages or type `1-3, 5`. Bangla digits work.
- **Organize, Reorder, Rotate, Duplicate, Insert Blank, Reverse:** one page grid with drag and drop by mouse or touch, buttons for keyboards, and undo.
- **JPG and PNG to PDF:** A4, Letter or the image's own size, with margins. Photos taken sideways come out upright.
- **PDF to JPG and PNG:** chosen pages at 96, 150 or 300 dpi.
- **Fixed in Merge PDF:** links between pages used to point at hidden copies of those pages. They now go to the right page, and nothing is stored twice.
- **Database changes:** none. **APIs created or changed:** none.

## Phase 2, part 2: watermark, page numbers, passwords and metadata

- **Watermark PDF:** text in any language or a logo, seven positions or repeated across the page, size, color, direction and strength.
- **Add Page Numbers:** English or Bangla, four styles, six positions, any first number, any pages (so a cover can be skipped).
- Both show a live preview made by the tool itself, so it can't differ from the download. Marks sit upright on turned and cropped pages. Bookmarks and form fields survive.
- **Protect PDF:** AES-256, the strongest encryption in the PDF standard. The tool checks that the new file can't be opened without the password.
- **Unlock PDF:** needs the password. For files that only have restrictions, it needs the owner's password. It doesn't guess or break passwords.
- **Metadata Viewer and Inspect Permissions:** details, dates, apps, XMP, page sizes, attachments, scripts, signatures, photos with camera details, encryption and what the owner allows.
- **Remove Metadata:** clears all of those details, on every page and inside JPG photos, and deletes unused leftovers from the file.
- **JPG to PDF** no longer passes on where and when a photo was taken.
- **Fixed in the PDF library:** unlocking lost the title and left many files marked as locked, and a bracket in a title could damage the file. See TECHNICAL_ARCHITECTURE.md.
- **Database changes:** none. **APIs created or changed:** none.

## Phase 2, part 3: page-level merging

- **Merge PDF** takes JPG and PNG images as well as PDFs. **Arrange pages** shows every page of every file, to mix, rotate, copy, delete or add blanks before merging.
- **Add Pages from Another PDF:** new. The pages go after the selected page.
- Both use the same page grid as Organize Pages, now in `components/tools/page-editor.tsx`. Links keep working between pages of one file, even when another file's pages sit between them.
- **Database changes:** none. **APIs created or changed:** none.

## Phase 2, part 4: Compress PDF and the first server

- **Compress PDF:** Light, Balanced, Strong, your own settings, or a size you need. Shows both sizes, the percentage saved, and every page before and after, with a border to drag and a zoom.
- It says so when a file can't get smaller, or can't reach the size asked for and stay readable. It never hands back a file that isn't smaller.
- Only pictures are compressed. Text, links, bookmarks and forms stay as they are. If the colors of a page would change, its pictures are left alone.
- **The server** (`backend/`): Python and FastAPI. It checks each upload, handles a few files at a time, each in its own limited program, and deletes both files after use. See `backend/README.md`.
- **Containers:** `docker compose up --build` starts the whole site, with the server cut off from the internet.
- **Without a server,** the site still works, and Compress PDF is marked "Soon".
- **Database changes:** none. **APIs created:** the first four addresses, in API_DOCUMENTATION.md.

## Test results

`npm test`: 103 passed, 1 skipped (a mouse-only drag test, on the phone profile). Run on Chromium, desktop and phone sizes.

Server tests (`pytest` in `backend/`): 20 passed.

Checked separately, on a cloud machine:

| Check | Result |
|---|---|
| Reorder, rotate, extract, merge and split 6 sample PDFs, one of them Bangla (30 outputs) | Pages look identical to the originals in a second PDF program (up to 14 pages of each, compared at reduced size). A seventh, damaged file was refused with a reason |
| The same 30 outputs in a strict checker (qpdf) | 27 clean. 3 from one file have a harmless warning, see below |
| 600-page PDF: open, save a new order, split into 300 files | 0.5 s, 0.4 s, 1.0 s. Longest freeze 0.5 s |
| 60 pages to JPG at 150 dpi | 2.5 s |
| 12-megapixel PNG to PDF | 1.8 s, with a 0.9 s freeze |
| Unlock and re-lock 38 files locked by another program (qpdf) with 128-bit RC4, 128-bit AES and 256-bit AES | Pages look identical, titles and XMP are kept, qpdf finds no problems. Locked again with a Bangla password, they open in qpdf and in PDFium, which Chrome uses |
| Number, watermark and clean 6 sample PDFs, one of them Bangla | Only the marks changed on the pages; cleaned files look identical. One file has the harmless warning described below |
| 600-page PDF: watermark, English numbers, Bangla numbers, protect, remove metadata | 0.9 s, 0.9 s, 7.9 s, 1.3 s, 0.3 s. Longest freeze 0.35 s |
| Mix 20 pages of 6 sample PDFs, one of them Bangla, in a shuffled order | Every page looks identical to its original, and qpdf finds no problems |
| Arrange 605 pages from two files | Opens in 0.2 s, merges in 0.9 s, longest freeze 0.1 s |
| Merge four files, about 196 MB in total (Phase 1) | 1.9 s, longest freeze 0.12 s |
| Compress 7 sample PDFs at Strong, one of them Bangla | 5 got smaller: by 96%, 46%, 23%, 15% and 10%. One can't get smaller and one is damaged, and the tool says so. qpdf finds no problems |
| Compress an 82 MB scanned book | Balanced: 18 MB in 13 s. Asked for 10 MB: 7.6 MB in 49 s |
| 22 kinds of picture (gray, CMYK, masks, inverted and others) before and after, in PDFium and PDF.js | Colors match on every page |
| Whole site in containers: compress the 82 MB book, then try to reach the internet from the server | Same result. The server can't get out, can't be reached from outside, and its folder is empty afterwards |
| Refuse a 110 MB file; leave during an upload | Refused before it's stored; the part already sent is deleted |

## Known limitations

- Merging, splitting, and removing, copying or adding pages drop **bookmarks and fillable form fields**. The tools warn first. Moving and rotating pages keep them.
- Password-protected PDFs must go through Unlock PDF before other tools can use them.
- Unlock PDF accepts the password that opens a file, even if its owner also set restrictions, and removes both. The page tells visitors to unlock only files they have the right to change.
- Bangla page numbers are pictures, so they can't be searched or copied. The PDF library can't place Bangla letters correctly as text.
- PDF/A files can't be locked, because that standard forbids it. The tool explains this.
- Protected files haven't been tried in Adobe Acrobat.
- Remove Metadata leaves comments (with their authors' names), form entries and attached files. The page says so.
- Changing a PDF makes its digital signatures invalid. The tool pages say so, but the tools don't detect signatures.
- Compress PDF shrinks files that are mostly text by little. Fonts, black-and-white scans, pictures with a color list and pictures in special print colors aren't compressed yet.
- Compressing breaks digital signatures, and may break PDF/A rules. The files haven't been tried in Adobe Acrobat.
- Compress PDF accepts 100 MB and 2,000 pages. The upload must finish in five minutes, which takes about 3 Mbps for the largest files.
- The server is one program on one machine. A restart ends the work in progress, and visitors must start again.
- When a stream's length is stored separately, pdf-lib can drop the last byte of its checksum. Pages look the same, but strict checkers show a warning.
- HEIC and WebP images aren't accepted.
- Not tested in Safari or Firefox, or on a real phone. Large files may exceed a phone's memory.
- The interface is English only. The language menu shows Bangla as "Soon".
- Terms of Service, Help Center, Contact, cookie and retention policies aren't written. They need business details and a lawyer.
- Not deployed anywhere. Compress PDF needs a host that runs containers, which costs money each month.

## Decisions made

- **26 December 2026: browser tools are free and unlimited.** Limits and payment apply only to tools that need a server.

## Open decisions

1. **Brand name.** A quick web search found no PDF product called Potro. That isn't a trademark or domain check.
2. **Repository visibility.** Public today.
3. **Homepage headline.** "Everything You Need to Work Smarter with PDFs" is close to iLovePDF's "Every tool you need to work with PDFs in one place" and Smallpdf's "work smarter with documents". A headline about privacy or Bangla would be more distinctive.

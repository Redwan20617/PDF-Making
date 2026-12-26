# Project status

Last updated: 26 December 2026

| Phase | State |
|---|---|
| 0. Project audit | Done |
| 1. Design and foundation | Done |
| 2. Core PDF tools | 7 of the 12 priority tools done; 14 tools live in all |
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

## Test results

`npm test`: 63 passed, 1 skipped (a mouse-only drag test, on the phone profile). Run on Chromium, desktop and phone sizes.

Checked separately, on a cloud machine:

| Check | Result |
|---|---|
| Reorder, rotate, extract, merge and split 6 sample PDFs, one of them Bangla (30 outputs) | Pages look identical to the originals in a second PDF program (up to 14 pages of each, compared at reduced size). A seventh, damaged file was refused with a reason |
| The same 30 outputs in a strict checker (qpdf) | 27 clean. 3 from one file have a harmless warning, see below |
| 600-page PDF: open, save a new order, split into 300 files | 0.5 s, 0.4 s, 1.0 s. Longest freeze 0.5 s |
| 60 pages to JPG at 150 dpi | 2.5 s |
| 12-megapixel PNG to PDF | 1.8 s, with a 0.9 s freeze |
| Merge four files, about 196 MB in total (Phase 1) | 1.9 s, longest freeze 0.12 s |

## Known limitations

- Merging, splitting, and removing, copying or adding pages drop **bookmarks and fillable form fields**. The tools warn first. Moving and rotating pages keep them.
- Password-protected PDFs can't be used until the password is removed.
- Changing a PDF makes its digital signatures invalid. The tool pages say so, but the tools don't detect signatures.
- When a stream's length is stored separately, pdf-lib can drop the last byte of its checksum. Pages look the same, but strict checkers show a warning.
- HEIC and WebP images aren't accepted.
- Not tested in Safari or Firefox, or on a real phone. Large files may exceed a phone's memory.
- The interface is English only. The language menu shows Bangla as "Soon".
- Terms of Service, Help Center, Contact, cookie and retention policies aren't written. They need business details and a lawyer.
- Not deployed anywhere.

## Decisions made

- **26 December 2026: browser tools are free and unlimited.** Limits and payment apply only to tools that need a server.

## Open decisions

1. **Brand name.** A quick web search found no PDF product called Potro. That isn't a trademark or domain check.
2. **Repository visibility.** Public today.
3. **Homepage headline.** "Everything You Need to Work Smarter with PDFs" is close to iLovePDF's "Every tool you need to work with PDFs in one place" and Smallpdf's "work smarter with documents". A headline about privacy or Bangla would be more distinctive.

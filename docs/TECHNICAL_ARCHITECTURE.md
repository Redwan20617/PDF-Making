# Technical architecture

## Today

```
Browser ── pages ───────────── Next.js (frontend/)
   │                               │
   │                               └── /api/v1/* is passed on ── FastAPI (backend/) ── one program for each file
   └── PDF work for 22 tools happens here: @cantoo/pdf-lib (read, write) and PDF.js (previews, page images)
```

Compress PDF is the only tool that uses the server.

| Part | Choice | Why |
|---|---|---|
| Site | Next.js 16, React 19, TypeScript | As the brief asks. Every page is prerendered. |
| Styling | Tailwind CSS 4 | Tokens are in `app/globals.css` |
| PDF editing | `@cantoo/pdf-lib` (MIT) | Maintained fork; the original's last release was in 2021 |
| PDF previews | `pdfjs-dist` (Apache-2.0) | Served from our own address by `scripts/copy-pdfjs.mjs` |
| Drag and drop | `@dnd-kit/core`, `@dnd-kit/sortable` (MIT) | The browser's own drag and drop doesn't work by touch |
| Bangla letters | Noto Sans Bengali through `@fontsource/noto-sans-bengali` (OFL-1.1) | Watermarks and page numbers look the same on every device. The licence allows commercial use |
| ZIP files | `fflate` (MIT) | Small, and loaded only when needed |
| Server | FastAPI (MIT) on Python 3.13 | As the brief asks |
| Compression | pikepdf (MPL-2.0), Pillow (MIT-CMU) | Reads and writes the PDF, and makes its pictures smaller |
| Color check | pypdfium2 (BSD-3-Clause / Apache-2.0) | Draws pages before and after, the way Chrome does |
| Tests | Playwright, pytest | Run real files through the production build and the server |

### Folders in `frontend/`

| Folder | Contents |
|---|---|
| `app/` | Pages |
| `components/ui/` | Design system |
| `components/tools/` | One component per kind of tool, plus the parts they share |
| `lib/tools.ts` | Tool catalogue: names, addresses, categories |
| `lib/live-tools.ts` | Page content for tools that work. Being listed here is what makes a tool live |
| `lib/pdf/` | PDF operations, with no interface code |
| `tests/` | Automated tests |

### Adding a tool

1. Write the operation in `lib/pdf/`. Open files with `openPdf`, which handles damaged and locked files. Finish with `savePdf`, which checks the output. Copy pages with `copyPages` from `lib/pdf/copy-pages.ts`, never pdf-lib's own (see below).
2. Write its interface in `components/tools/` from the shared parts: `SinglePdf` or `useFileList` to choose files, `PageGrid` for pages, `useJob` and `JobView` for progress, cancelling and downloads. Import `lib/pdf` with `await import(...)` so the 600 KB library loads only when needed.
3. Add its page content to `lib/live-tools.ts`. That turns on its page, badge, sitemap entry and search listing.
4. Add the component to `WORKSPACES` in `app/tools/[slug]/page.tsx`.
5. Test it with real files, including a damaged and a locked one. Import `test` from `tests/fixtures.ts`, which fails if anything leaves the page.

### Why we don't use pdf-lib's `copyPages`

It follows links from page to page. A page that was left out stayed hidden in the new file, and links between pages pointed at hidden copies. Documents that share one list of pictures between all pages, or group form fields, leaked removed content the same way. `lib/pdf/copy-pages.ts` fixes all of these, and `tests/pages.spec.ts` proves it.

When every page is kept, `arrangePages` edits the original document instead, so bookmarks and form fields survive.

### Other corrections to pdf-lib

- **Locked files** (`lib/pdf/decrypt-fix.ts`). pdf-lib 2.11.1 decrypts parts of a file that are never encrypted, and doesn't escape decrypted text. Unlocked files lost their title, still said they were encrypted, or broke. Remove the correction when `tests/security.spec.ts` passes without it.
- **Marks on pages** (`lib/pdf/stamp.ts`). pdf-lib's own `drawText` and `drawImage` copy shared lists of fonts and pictures into every page. Numbering a 600-page file made it 11.3 MB instead of 0.6 MB, so marks are written directly.
- **Bangla text** is drawn by the browser and placed as a picture, because pdf-lib can't position Bangla letters correctly.

## Browser or server?

The brief describes sending every file to a server. It also says to use that design only where appropriate, so work is split:

| | Browser | Server |
|---|---|---|
| Used for | Page-level work: merge, split, rotate, images, watermark | Compression today. Office conversion, OCR and AI later |
| Privacy | The file never leaves the device | Uploaded, processed, deleted after use |
| Cost per use | None | Processing, storage, traffic |
| Usage limits | **Can't be enforced** | Enforced by the backend |

The last row matters for the business model. Anyone can bypass a limit that lives in the browser, so paid limits must attach to server tools.

**Decided on 26 December 2026:** browser tools are free and unlimited. Limits and payment apply only to tools that need a server. The numbers in `lib/limits.ts` protect the visitor's memory; they aren't plan limits.

## The server

```
Browser → site → FastAPI: checks size and type → waits for a free place → compress program → result → deleted
```

| File in `backend/app/` | What it does |
|---|---|
| `main.py` | Addresses, upload, error messages |
| `jobs.py` | Queue, one secret key for each job, cancelling, deleting |
| `sandbox.py` | Limits on time, memory and output, and no network, for the program that opens the file |
| `compress.py` | The compression itself. Runs as its own program, once for each file |
| `settings.py` | Every limit |

**This is simpler than the brief's stack, on purpose.** The brief lists Celery, Redis, PostgreSQL and S3 storage, and says to use them only where appropriate. One tool with files that live for a few minutes needs none of them, and each would cost money and care every month. The queue is in memory and the files are on the server's disk.

| Add | When |
|---|---|
| Redis and Celery | One machine isn't enough, or a restart must not lose work |
| S3-compatible storage | Files must outlive a job, or there's more than one machine |
| PostgreSQL | Accounts, history or paid limits arrive (Phases 6 and 7) |

The addresses the browser uses don't change when that happens.

### How compression works

1. Find how large each picture is drawn on the pages, in every place it's used.
2. Shrink pictures that hold more detail than the chosen level needs, and save them as JPG. Keep the old one if the new one isn't smaller.
3. Drop unused objects and pack the rest tightly.
4. Draw pages from both files. If the colors differ, start again and leave the pictures alone.
5. For a size the visitor asked for, look for the gentlest setting that fits.

### Why the site passes uploads on in its own code

Next.js can forward requests with a rewrite, but it cuts off uploads after 10 MB. `app/api/v1/[...path]/route.ts` sends the file on as it arrives, without keeping it in memory.

### Library licences (checked on PyPI, 26 December 2026)

| Library | Licence | Closed-source commercial use |
|---|---|---|
| **PyMuPDF** | AGPL-3.0 or paid | **Needs a paid licence, or publishing our source** |
| **Ghostscript** (not on PyPI) | AGPL or paid | **Same** |
| pypdf | BSD-3-Clause | Yes |
| pypdfium2 | BSD-3-Clause / Apache-2.0 | Yes |
| pikepdf (qpdf) | MPL-2.0 | Yes; share changes made to its own files |
| pdfplumber, python-docx, pdf2docx | MIT | Yes. pdf2docx is built on PyMuPDF, so **the AGPL question applies to it too** |
| PaddleOCR, pytesseract | Apache-2.0 | Yes |
| OCRmyPDF | MPL-2.0 | Yes, but check whether the setup calls Ghostscript |

In use: pypdfium2 for rendering and pikepdf for structure and compression. PyMuPDF only if a licence is bought. This is an engineering reading, not legal advice.

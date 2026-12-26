# Technical architecture

## Today

```
Browser ── static pages ── Next.js (frontend/)
   └── PDF work happens here: @cantoo/pdf-lib (read, write) and PDF.js (previews, page images)
```

| Part | Choice | Why |
|---|---|---|
| Site | Next.js 16, React 19, TypeScript | As the brief asks. Every page is prerendered. |
| Styling | Tailwind CSS 4 | Tokens are in `app/globals.css` |
| PDF editing | `@cantoo/pdf-lib` (MIT) | Maintained fork; the original's last release was in 2021 |
| PDF previews | `pdfjs-dist` (Apache-2.0) | Served from our own address by `scripts/copy-pdfjs.mjs` |
| Drag and drop | `@dnd-kit/core`, `@dnd-kit/sortable` (MIT) | The browser's own drag and drop doesn't work by touch |
| ZIP files | `fflate` (MIT) | Small, and loaded only when needed |
| Tests | Playwright | Runs real files through the production build |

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

## Browser or server?

The brief describes sending every file to a server. It also says to use that design only where appropriate, so work is split:

| | Browser | Server |
|---|---|---|
| Used for | Page-level work: merge, split, rotate, images, watermark | Compression, Office conversion, OCR, AI |
| Privacy | The file never leaves the device | Uploaded, processed, deleted on a schedule |
| Cost per use | None | Processing, storage, traffic |
| Usage limits | **Can't be enforced** | Enforced by the backend |

The last row matters for the business model. Anyone can bypass a limit that lives in the browser, so paid limits must attach to server tools.

**Decided on 26 December 2026:** browser tools are free and unlimited. Limits and payment apply only to tools that need a server. The numbers in `lib/limits.ts` protect the visitor's memory; they aren't plan limits.

## Planned server side (starts in Phase 2 with Compress PDF)

```
Browser → FastAPI → checks (login, plan, file) → Redis queue → Celery worker → private storage → short-lived download link
```

- PostgreSQL holds accounts, jobs and usage. Files live in S3-compatible storage, never in the database.
- Workers run in isolated containers with no internet access, and with time, memory and page limits.
- Office conversion runs LibreOffice in the background.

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

Recommended: pypdfium2 for rendering and pikepdf for structure and compression, with PyMuPDF only if a licence is bought. This is an engineering reading, not legal advice.

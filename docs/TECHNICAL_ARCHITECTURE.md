# Technical architecture

## Today

```
Browser ── static pages ── Next.js (frontend/)
   └── PDF work happens here: @cantoo/pdf-lib (read, write) and PDF.js (previews)
```

| Part | Choice | Why |
|---|---|---|
| Site | Next.js 16, React 19, TypeScript | As the brief asks. Every page is prerendered. |
| Styling | Tailwind CSS 4 | Tokens are in `app/globals.css` |
| PDF editing | `@cantoo/pdf-lib` (MIT) | Maintained fork; the original's last release was in 2021 |
| PDF previews | `pdfjs-dist` (Apache-2.0) | Served from our own address by `scripts/copy-pdfjs.mjs` |
| Tests | Playwright | Runs real files through the production build |

### Folders in `frontend/`

| Folder | Contents |
|---|---|
| `app/` | Pages |
| `components/ui/` | Design system |
| `components/tools/` | One component per working tool |
| `lib/tools.ts` | Tool catalogue: names, addresses, categories, page content |
| `lib/pdf/` | PDF operations, with no interface code |
| `tests/` | Automated tests |

### Adding a tool

1. Write the operation in `lib/pdf/`. Open files with `openPdf`, which handles damaged and locked files.
2. Write its interface in `components/tools/`, following `merge-tool.tsx`. Import `lib/pdf` with `await import(...)` so the 600 KB library loads only when needed.
3. In `lib/tools.ts`, move the tool out of `planned(...)` and give it a `live` block. That turns on its page, badge, sitemap entry and search listing.
4. Add the component to `WORKSPACES` in `app/tools/[slug]/page.tsx`.
5. Test it with real files, including a damaged and a locked one.

## Browser or server?

The brief describes sending every file to a server. It also says to use that design only where appropriate, so work is split:

| | Browser | Server |
|---|---|---|
| Used for | Page-level work: merge, split, rotate, images, watermark | Compression, Office conversion, OCR, AI |
| Privacy | The file never leaves the device | Uploaded, processed, deleted on a schedule |
| Cost per use | None | Processing, storage, traffic |
| Usage limits | **Can't be enforced** | Enforced by the backend |

The last row matters for the business model. Anyone can bypass a limit that lives in the browser, so paid limits must attach to server tools.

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

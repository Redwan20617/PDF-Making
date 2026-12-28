# PDF-Making

An online PDF productivity platform, in development under the working name **Potro**.

**Working today:** 71 tools. All of them work in the browser with no upload: the PDF editor, annotate, sign, fill, create and detect forms, merge, add pages from another PDF, split, extract, remove, organize, reorder, rotate, duplicate, insert blank and reverse pages, JPG, PNG, Word, Excel, PowerPoint, HTML, text and Markdown to PDF, PDF to Word, Excel, PowerPoint, JPG, PNG, text, Markdown, HTML, EPUB, JSON and CSV, extract tables, images and links, compare, repair, compress, optimize for web, flatten, watermark, stamp, header and footer, page numbers, crop, change page size, grayscale, links and bookmarks, attach, view and remove attached files, protect, unlock, redact, view and remove metadata, inspect permissions, fonts, page direction and accessibility, validate signatures, and OCR PDF, Bangla OCR, Image to Text, Scanned PDF to Word and Excel, and Bijoy to Unicode, which turns old SutonnyMJ text into normal Bangla. Where there's a server, Word, Excel and PowerPoint to PDF use it, for more kinds of files, and it deletes each file after the work. Every other tool in the catalogue is marked "Soon" and does nothing yet.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
cd frontend
npm install
npm run dev
```

Then open http://localhost:3000.

Those three tools stay marked "Soon" until you also run the server. [backend/README.md](backend/README.md) explains how, and how to start everything at once with Docker.

## Check a change

```bash
npm run typecheck
npx playwright install chromium   # first time only
npm test                          # builds the site, then tests it on desktop and phone sizes
```

`npm test` also starts the server, so install that first. See [backend/README.md](backend/README.md), which covers the server's own tests too.

## Settings

Copy `frontend/.env.example` to `frontend/.env.local`. `NEXT_PUBLIC_SITE_URL` must be the real address before the site goes public, because canonical links and the sitemap use it.

Without `API_URL`, `npm run build` makes a site of plain files in `frontend/out/`, with all 71 tools, in English and, below `/bn`, in Bangla. See [GO_LIVE](docs/GO_LIVE.md).

## Documents

| File | What it covers |
|---|---|
| [PROJECT_STATUS](docs/PROJECT_STATUS.md) | What works, what doesn't, open decisions |
| [DEVELOPMENT_ROADMAP](docs/DEVELOPMENT_ROADMAP.md) | Phases and the tools in each |
| [TECHNICAL_ARCHITECTURE](docs/TECHNICAL_ARCHITECTURE.md) | How it's built, and how to add a tool |
| [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md) | Proposed tables (no database exists yet) |
| [API_DOCUMENTATION](docs/API_DOCUMENTATION.md) | The API that our server tools use, and the plan for the rest |
| [SECURITY_CHECKLIST](docs/SECURITY_CHECKLIST.md) | Security work, done and outstanding |
| [GO_LIVE](docs/GO_LIVE.md) | How to put the site on the internet, step by step |

# PDF-Making

An online PDF productivity platform, in development under the working name **Potro**.

**Working today:** 22 tools, all in the browser with no upload: merge, add pages from another PDF, split, extract, remove, organize, reorder, rotate, duplicate, insert blank and reverse pages, JPG and PNG to PDF, PDF to JPG and PNG, watermark, page numbers, protect, unlock, view and remove metadata, and inspect permissions. Every other tool in the catalogue is marked "Soon" and does nothing yet.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
cd frontend
npm install
npm run dev
```

Then open http://localhost:3000.

## Check a change

```bash
npm run typecheck
npx playwright install chromium   # first time only
npm test                          # builds the site, then tests it on desktop and phone sizes
```

## Settings

Copy `frontend/.env.example` to `frontend/.env.local`. `NEXT_PUBLIC_SITE_URL` must be the real address before the site goes public, because canonical links and the sitemap use it.

## Documents

| File | What it covers |
|---|---|
| [PROJECT_STATUS](docs/PROJECT_STATUS.md) | What works, what doesn't, open decisions |
| [DEVELOPMENT_ROADMAP](docs/DEVELOPMENT_ROADMAP.md) | Phases and the tools in each |
| [TECHNICAL_ARCHITECTURE](docs/TECHNICAL_ARCHITECTURE.md) | How it's built, and how to add a tool |
| [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md) | Proposed tables (no database exists yet) |
| [API_DOCUMENTATION](docs/API_DOCUMENTATION.md) | Proposed API (no API exists yet) |
| [SECURITY_CHECKLIST](docs/SECURITY_CHECKLIST.md) | Security work, done and outstanding |

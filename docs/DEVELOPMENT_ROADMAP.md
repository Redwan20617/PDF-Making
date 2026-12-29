# Development roadmap

A tool counts as done only when it works on real files, its output is checked, errors are handled, it works on a phone, automated tests pass and these documents are updated.

`B` = can run in the browser. `S` = needs a server.

## What the reference products do

Read on 26 December 2026. [iLovePDF](https://www.ilovepdf.com/pricing) and [Smallpdf](https://smallpdf.com/pricing) were read directly. Adobe's site refuses automated visits, so its row comes from search extracts of [Adobe's help pages](https://helpx.adobe.com/document-cloud/faq/try-acrobat-online-services.html) and may be out of date.

| | How it's organized | Free plan | Paid plan |
|---|---|---|---|
| iLovePDF | Seven tool groups, reusable workflows, desktop and mobile apps | Limited tools, small batches (25 files per merge, 1 to 2 for most others) | US$5 a month billed yearly, US$9 monthly. Larger batches, AI credits, no ads |
| Smallpdf | Six shortcuts in the menu, then a full list | Daily download limit, limited AI | 7-day trial, then unlimited use, OCR and text editing |
| Adobe Acrobat | One page per task, leading to sign-in | One free task without an account, then one per 30 days for premium tools | Subscription, with AI sold separately |

**What this means for us**

- **Our opening is privacy.** Smallpdf's merge page says files go to its servers and are deleted after an hour. In our 71 tools, files never leave the device, unless the site runs with our server: then Word, Excel and PowerPoint to PDF use it. Do as much as possible in the browser, and say so on each page.
- **Our second opening is Bangla.** iLovePDF's menu offers 26 languages, and Bangla isn't one of them. Our whole site has been in Bangla too since 28 December 2026.
- **Merge has caught up.** Smallpdf shows every page while merging and accepts images. Ours now does both.
- **They limit server work and batch size,** which fits our decision: browser tools are free and unlimited, and only server tools have limits.

## Phase 1: design and foundation (done)

## Phase 2: core PDF tools (done)

| Tool | Where | State |
|---|---|---|
| Merge PDF | B | Done |
| Split PDF, Extract Pages, Remove Pages | B | Done |
| Organize, Reorder, Rotate, Duplicate, Insert Blank, Reverse (one page grid serves all) | B | Done |
| JPG to PDF, PNG to PDF | B | Done |
| PDF to JPG, PDF to PNG | B | Done |
| Watermark PDF, Add Page Numbers | B | Done, in English and Bangla |
| Protect PDF, Unlock PDF | B | Done. Known password only. Limits on printing and copying go without one |
| Metadata Viewer, Remove Metadata, Inspect Permissions | B | Done |
| Add Pages from Another PDF; page-level control and images in Merge | B | Done. Uses the same page grid |
| Compress PDF | B | Done. It started on the server, and works in the browser since 27 December 2026 |

## Phase 3: conversion and editing (in progress)

In this order:

1. **Office to PDF (S):** Word, Excel and PowerPoint. **Done.**
2. **PDF to Office (S):** Word, Excel and PowerPoint. **Done.** Measured on 79 PDFs; see PROJECT_STATUS.md.
3. **PDF Editor and Annotate PDF (B). Done.** Changing words and pictures that are in the PDF is its own mode, apart from adding things on top. Whole paragraphs, pictures and several things at once came later, then a page that makes room when a paragraph grows, and text that goes on to the next page.
4. **Forms (B). Done.** Fill PDF Form, Create Fillable PDF and Detect Form Fields share one set of fields and one way of saving.
5. **Page tools (B). Done.** Header and footer, stamps, crop, links and bookmarks, and attaching, viewing and removing files.

Then the smaller ones:

- **Other conversions. Mostly done (B):** HTML, Text and Markdown to PDF, and PDF to Markdown, HTML, EPUB, JSON and CSV. PDF/A needs a server. Word, Excel and PowerPoint to PDF work in both: in the browser on a site without a server, and with LibreOffice where there's one, which also reads DOC, XLS and PPT files. Charts are drawn in both. Later: surface charts and the new kinds of Office 2016, colors that follow a formula, shadows, and a font as wide as Cambria (Caladea is free).
- **Page tools, later:** stamps saved for the next visit, different margins for odd and even pages, and a crop that also deletes what's cut off.
- **Editor, later:** columns and large tables that go on to the next page, turning things by any angle, underlined text, and changing comments that are already in a file.
- **Forms, later:** the same field in several places at once, list boxes, calculations, a form that starts from an empty page, and templates as files. Moving templates between devices needs accounts (Phase 6).
- **Redact, later:** finding phone numbers, email addresses and ID numbers by itself, the same box on every page, keeping bookmarks, and searchable text on redacted pages, read from the finished picture (needs OCR, Phase 4).
- **Optimize:** Repair, Flatten and Optimize for Web are **done (B)**. Later: smaller fonts and black-and-white scans in Compress PDF.
- **Inspect. Mostly done (B):** page direction, fonts and accessibility. The PDF/A check needs a server.

## Phase 4: OCR and extraction

**Done (part 1):** OCR PDF, Bangla OCR and Image to Text, since 27 December 2026 in the browser. How they work and what we measured is in TECHNICAL_ARCHITECTURE.md.

**Done (part 2):** PDF to Text, in the browser.

**Done (part 3):** Scanned PDF to Word and Scanned PDF to Excel, since 27 December 2026 in the browser.

**Done (part 4):** PDF to Markdown, HTML, EPUB, JSON and CSV, and extraction of tables, images and links, all in the browser.

**Done (part 5):** Bijoy to Unicode, for Word files and pasted text, in the browser. Next steps if people ask for them: Excel, PowerPoint and TXT files, and old text in PDF to Text.

Later: searchable text on redacted pages, straightening the page itself, more languages.

**Bangla finding (26 December 2026).** Text extracted with pypdf from a Bangla PDF made in LibreOffice came out scrambled ("এটি" became "এথি"), although the page looked perfect. If more documents show the same, Bangla PDF to Word needs OCR even for PDFs that aren't scans. Test this on real documents before choosing a design.

**Update.** PDF to Word reads such files correctly when the PDF says which letters it holds ("ActualText"), which LibreOffice and Chrome both write. Files without that, and files in old Bijoy fonts, need OCR PDF, which gives their text. PDF to Word refuses the first kind instead of handing over wrong letters. Scanned PDF to Word converts both, by reading how they look.

**OCR engine.** Tesseract is in use. It was measured on pages we made ourselves, so collect real Bangla scans and phone photos, measure again, and compare with PaddleOCR, EasyOCR and Surya if the results are poor. No handwriting claims.

## Phase 5: AI document intelligence

Chat with PDF, summaries, translation, data extraction, question generator, explainer. Comparing two versions is done already, without AI. Answers cite pages, and say so when the document doesn't contain the answer.

## Phase 6: user workspace

Accounts, dashboard, files and folders, history, retention controls, saved workflows.

## Phase 7: commercial features

Order of work: backend permission checks, then usage tracking, then payments, then the subscription pages.

- Launch with **Free** and **Premium**. Business and Enterprise come later as rows in the same plan tables.
- Stripe doesn't list every country for merchants, so confirm which gateways the business can use. For Bangladesh, SSLCommerz is the first to investigate.
- Premium starts only after a verified payment webhook, never because the browser reports success.

## Phase 8: advanced platform

Batch processing, workflow builder, developer API, teams, asking others to sign, MCP server on the same services as the API.

## Phase 9: production readiness

Security audit, load testing, monitoring, backups with a restore test, deployment, legal pages. The setup for one public server is done, see [GO_LIVE.md](GO_LIVE.md).

## How the brief's tool list maps to our pages

We have 80 tool pages: 79 for the brief's list, and Bijoy to Unicode, which we added. The brief lists several tools that do the same job. Each job has one page, because near-identical pages hurt search ranking and the brief rules them out.

| Brief | Page |
|---|---|
| Split by range, split by file size | Split PDF |
| Extract Specific Pages, Extract Page Content | Extract Pages, PDF to Text |
| Reduce PDF Size, Optimize PDF | Compress PDF |
| Linearize PDF | Optimize for Web |
| Encrypt, Decrypt | Protect PDF, Unlock PDF |
| Add Text, Images, Shapes | PDF Editor |
| Highlight, Comments, Freehand | Annotate PDF |
| Extract Structured Data | Extract Data |
| Extract Metadata, Page Counter, File Information | Metadata Viewer |
| Draw, Upload, Type Signature, Initials, Date | Sign PDF |
| Multi-party Signing, Audit Trail | Request Signatures |
| Form field types, Save Form Templates | Create Fillable PDF |
| Multiple Images to PDF | JPG to PDF, PNG to PDF |

Two addresses differ from the tool name because the brief gives that address to a category: Organize Pages is `/tools/organize-pdf-pages` and the PDF Editor is `/tools/pdf-editor`.

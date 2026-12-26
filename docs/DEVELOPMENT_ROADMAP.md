# Development roadmap

A tool counts as done only when it works on real files, its output is checked, errors are handled, it works on a phone, automated tests pass and these documents are updated.

`B` = can run in the browser. `S` = needs a server.

## Phase 1: design and foundation (done)

## Phase 2: core PDF tools (next)

| Tool | Where | State |
|---|---|---|
| Merge PDF | B | Done |
| Split PDF, Extract Pages, Remove Pages | B | Next |
| Rotate, Reorder and Organize Pages (one thumbnail grid serves all) | B | Next |
| JPG to PDF, PNG to PDF | B | Next |
| PDF to JPG, PDF to PNG | B | |
| Watermark PDF, Add Page Numbers | B | Bangla text needs an embedded font |
| Protect PDF, Unlock PDF | B | Known password only |
| Metadata Viewer, Remove Metadata, Inspect Permissions | B | |
| Duplicate, Insert Blank, Add from Another PDF, Reverse | B | Small additions to the thumbnail grid |
| Compress PDF | S | First server tool, so it brings FastAPI, the job queue and storage with it |

## Phase 3: conversion and editing

- **Office to PDF (S):** Word, Excel, PowerPoint, HTML, Text and Markdown to PDF.
- **PDF to Office and others (S):** Word, Excel, PowerPoint, HTML, EPUB, PDF/A.
- **Editor (B):** text, images, shapes, annotations, links, bookmarks, crop, stamps, header and footer, attachments. Changing text that is already in a PDF is a separate, harder job and will be labelled separately from adding text on top.
- **Forms (B):** create, fill, detect fields.
- **Redact (S):** must delete the content, then prove it can't be extracted.
- **Optimize (S):** repair, flatten, grayscale, optimize for web, remove attachments.
- **Inspect:** page size, orientation, fonts, attachments, PDF/A check.

## Phase 4: OCR and extraction

OCR PDF, Bangla OCR, Image to Text, scanned PDF to Word and Excel, PDF to Text, Markdown, CSV and JSON, and extraction of tables, images and links.

**Bangla finding (26 December 2026).** Text extracted with pypdf from a Bangla PDF made in LibreOffice came out scrambled ("এটি" became "এথি"), although the page looked perfect. If more documents show the same, Bangla PDF to Word needs OCR even for PDFs that aren't scans. Test this on real documents before choosing a design.

**OCR engine.** Compare Tesseract and PaddleOCR on real Bangla documents and measure character error rate. Reports say PaddleOCR added Bengali in January 2026; this hasn't been confirmed in its official documentation. No handwriting claims.

## Phase 5: AI document intelligence

Chat with PDF, summaries, translation, data extraction, comparison, question generator, explainer. Answers cite pages, and say so when the document doesn't contain the answer.

## Phase 6: user workspace

Accounts, dashboard, files and folders, history, retention controls, saved workflows.

## Phase 7: commercial features

Order of work: backend permission checks, then usage tracking, then payments, then the subscription pages.

- Launch with **Free** and **Premium**. Business and Enterprise come later as rows in the same plan tables.
- Stripe doesn't list every country for merchants, so confirm which gateways the business can use. For Bangladesh, SSLCommerz is the first to investigate.
- Premium starts only after a verified payment webhook, never because the browser reports success.

Reference point, read on 26 December 2026: iLovePDF Premium is US$5 a month billed yearly or US$9 billed monthly, and includes 2,000 AI credits. Its free plan limits batch size, for example 25 files per merge against 500.

## Phase 8: advanced platform

Batch processing, workflow builder, developer API, teams, signatures and signature validation, MCP server on the same services as the API.

## Phase 9: production readiness

Security audit, load testing, monitoring, backups with a restore test, deployment, legal pages.

## How the brief's tool list maps to 79 pages

The brief lists several tools that do the same job. Each job has one page, because near-identical pages hurt search ranking and the brief rules them out.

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

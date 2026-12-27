# API documentation

The first API exists for our own site, to run the tools that use our server: Word, Excel and PowerPoint to PDF. It isn't open to outside developers: there are no API keys yet.

The browser uses `/api/v1/…` on the site, which passes the request to `/v1/…` on the server.

## Jobs

| Method and path | Purpose |
|---|---|
| `POST /v1/jobs/compress-pdf` | Send a PDF and start. The request body is the file itself. Returns `202` with `{ "id": "…", "token": "…" }`. Like the three `pdf-to-…` below, `ocr-pdf` and the two `scan-to-…`, it isn't used by the site since 27 December 2026, because the browser does this now. Kept for the planned API |
| `POST /v1/jobs/word-to-pdf`, `…/excel-to-pdf`, `…/powerpoint-to-pdf` | The same, with one DOCX or DOC, XLSX or XLS, PPTX or PPT file |
| `POST /v1/jobs/pdf-to-word`, `…/pdf-to-excel`, `…/pdf-to-powerpoint` | The same, with one PDF. Not used by the site, see above |
| `POST /v1/jobs/ocr-pdf` | The same, with one PDF. Not used by the site, see above |
| `POST /v1/jobs/scan-to-word`, `…/scan-to-excel` | The same, with one PDF of scans or photos. Not used by the site, see above |
| `GET /v1/jobs/{id}` | How far the work is |
| `GET /v1/jobs/{id}/result` | The new file |
| `GET /v1/jobs/{id}/preview` | What a new Office file looks like, as a PDF. `404` when there's none |
| `GET /v1/jobs/{id}/text` | `ocr-pdf`: the text that was read, in UTF-8. A form feed (`\f`) stands between two pages, in the order of `result.read`. `404` for other tools |
| `DELETE /v1/jobs/{id}` | Stop the work if it's still going, and delete its files now. Returns `204` |
| `GET /health` | `{ "ok": true }` while the server runs. Not reachable through the site |

The last five job addresses need the token from the first answer, in the header `Authorization: Bearer <token>`. A wrong token gets `404`, the same as a job that doesn't exist.

### Options, in the address of the first request


| Name | For | Values |
|---|---|---|
| `fit` | `excel-to-pdf` | `true` shrinks each sheet so that all its columns fit on the page. `false` by default |
| `pages` | `pdf-to-…`, `scan-to-…`, `ocr-pdf` | Pages to use, such as `1-3,7`. All of them by default. At most 200, or 50 for `scan-to-…` and `ocr-pdf` |
| `language` | `scan-to-…`, `ocr-pdf` | `both` (default), `bangla` or `english` |
| `again` | `ocr-pdf` | `true` also reads scans that hold text from an earlier reading, and replaces it. `false` by default |
| `text` | `pdf-to-excel`, `scan-to-excel` | `true` also takes the text and pictures outside tables. `false` by default |
| `sheets` | `pdf-to-excel`, `scan-to-excel` | `one` (default) puts everything on one sheet, `pages` makes a sheet for each page |
| `level` | `compress-pdf` | `light`, `balanced` (default), `strong`, `custom` or `target` |
| `dpi` | `compress-pdf` | 50 to 600, with `custom` |
| `quality` | `compress-pdf` | 20 to 95, with `custom` |
| `target` | `compress-pdf` | Largest size in bytes, 10,000 or more, with `target` |

### Status

```json
{
  "state": "done",
  "ahead": 0,
  "progress": { "stage": "pictures", "step": 4, "steps": 4, "attempt": 1 },
  "result": { "original": 3549424, "size": 665634, "page": 2, "reached": true, "smaller": true },
  "error": null
}
```

| Field | Meaning |
|---|---|
| `state` | `queued`, `running`, `done` or `failed` |
| `ahead` | Files waiting in front of this one |
| `progress.stage` | From PDF or a scan to Office, and `ocr-pdf`: `reading` (with `step` and `steps`, in pages), `writing`, `checking` |
| `result.size` | Bytes in the new file |
| `result.pages`, `result.fonts` | Office tools: number of pages, and up to 10 fonts to warn about. To PDF: the ones our server doesn't have. From PDF: the ones most computers don't have, and old Bijoy fonts |
| `result.shrunk` | Office to PDF: whether the largest pictures were made smaller, because all of them together needed too much memory |
| `result.preview` | From PDF: number of pages in the preview, or 0 when there's none |
| `result.pictures`, `result.recognized` | From PDF: pages placed as a picture because they hold no usable text, and scans whose stored text was used. Counted from 1 |
| `result.tables` | `pdf-to-excel`, `scan-to-excel`: number of tables |
| `result.read`, `result.kept`, `result.empty` | `ocr-pdf`: pages that were read, pages that had text already, and pages without words. Counted from 1 |
| `result.unsure`, `result.wrong` | `ocr-pdf` and `scan-to-…`: pages that probably have many mistakes. Only `ocr-pdf`: pages of `read` that also hold text that says something else than they show |
| `result.page` | The page with the largest changed picture, counted from 0, or `null` |
| `result.reached` | Whether the size asked for was reached; `null` without `target` |
| `result.smaller` | `false` means there's no new file, because it wouldn't be smaller |

A job and its files are deleted when it's asked for, or 30 minutes after the last request about it.

## Errors

```json
{ "error": { "code": "file_too_large", "message": "This file is larger than 100 MB, the most this tool can handle." } }
```

| Status | Codes |
|---|---|
| 400 | `invalid_options` |
| 404 | `not_found` |
| 408 | `too_slow` |
| 413 | `file_too_large` |
| 415 | `unsupported_file` |
| 429 | `too_many_requests` |
| 502, 503 | `unavailable` (from the site, when the server can't be reached), `busy` |

These come up after the upload, so they arrive in the job's `error`: `too_many_pages`, `file_damaged`, `password_required`, `too_complex`, `failed`; from PDF to Office `too_many_to_convert`, `no_text`, `unreadable_text` and `no_tables`; for `ocr-pdf` `too_many_to_read`, `has_text` and `nothing_read`; for `scan-to-…` `too_many_to_read`, `nothing_read` and `no_tables`; and for Office files `document_damaged`, `document_locked` and `unsupported_file`, when the file turns out to be of another kind.

## Planned

For more server tools and, in Phase 8, outside developers:

| Method and path | Purpose |
|---|---|
| `POST /v1/jobs/{tool}` | The same pattern for each new tool |
| `GET /v1/me/usage` | What's been used and what's left |

- Plan, limit and file checks run before the work starts. New codes: `not_signed_in` (401), `plan_required` (402), `limit_reached` (429).
- `Idempotency-Key` stops a retry from starting the same work twice.

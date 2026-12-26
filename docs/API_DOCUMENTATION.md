# API documentation

The first API exists for our own site, to run Compress PDF. It isn't open to outside developers: there are no API keys yet.

The browser uses `/api/v1/…` on the site, which passes the request to `/v1/…` on the server.

## Compress PDF

| Method and path | Purpose |
|---|---|
| `POST /v1/jobs/compress-pdf` | Send a PDF and start. The request body is the file itself. Returns `202` with `{ "id": "…", "token": "…" }` |
| `GET /v1/jobs/{id}` | How far the work is |
| `GET /v1/jobs/{id}/result` | The new PDF |
| `DELETE /v1/jobs/{id}` | Stop the work if it's still going, and delete both files now. Returns `204` |
| `GET /health` | `{ "ok": true }` while the server runs. Not reachable through the site |

The last three job addresses need the token from the first answer, in the header `Authorization: Bearer <token>`. A wrong token gets `404`, the same as a job that doesn't exist.

### Options, in the address of the first request

| Name | Values |
|---|---|
| `level` | `light`, `balanced` (default), `strong`, `custom` or `target` |
| `dpi` | 50 to 600, with `custom` |
| `quality` | 20 to 95, with `custom` |
| `target` | Largest size in bytes, 10,000 or more, with `target` |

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

These come up after the upload, so they arrive in the job's `error`: `too_many_pages`, `file_damaged`, `password_required`, `too_complex`, `failed`.

## Planned

For more server tools and, in Phase 8, outside developers:

| Method and path | Purpose |
|---|---|
| `POST /v1/jobs/{tool}` | The same pattern for each new tool |
| `GET /v1/me/usage` | What's been used and what's left |

- Plan, limit and file checks run before the work starts. New codes: `not_signed_in` (401), `plan_required` (402), `limit_reached` (429).
- `Idempotency-Key` stops a retry from starting the same work twice.

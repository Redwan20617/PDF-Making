# API documentation

**No API exists yet.** The tools available today run in the browser and call no server. This is the proposed shape for the first server tools, used by both the website and, later, outside developers.

Base path: `/v1`. Requests and responses are JSON, except file transfers.

| Method and path | Purpose |
|---|---|
| `POST /files` | Get a short-lived upload address |
| `POST /jobs` | Start work: `{ "tool": "compress-pdf", "files": ["…"], "options": {} }`. Returns `202` with the job |
| `GET /jobs/{id}` | Status, stage and results |
| `POST /jobs/{id}/cancel` | Stop a queued or running job |
| `GET /files/{id}/download` | Short-lived download address |
| `DELETE /files/{id}` | Delete now, without waiting for the schedule |
| `GET /me/usage` | What's been used and what's left |

## Rules

- Every file and job belongs to one owner. Asking for someone else's returns `404`, which doesn't reveal that it exists.
- Plan, limit and file checks run before a job is queued.
- `Idempotency-Key` on `POST /jobs` stops a retry from starting the same work twice.

## Errors

```json
{ "error": { "code": "limit_reached", "message": "You've used today's 5 OCR pages.", "details": { "resets_at": "2027-01-01T00:00:00Z" } } }
```

| Status | Codes |
|---|---|
| 400 | `invalid_options` |
| 401 | `not_signed_in` |
| 402 | `plan_required`: the plan doesn't include this feature |
| 404 | `not_found` |
| 413 | `file_too_large`, `too_many_pages` |
| 415 | `unsupported_file` |
| 422 | `file_damaged`, `password_required` |
| 429 | `limit_reached`, `too_many_requests` |

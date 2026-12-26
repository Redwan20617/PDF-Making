# Database schema

**No database exists yet.** The tools that use our server don't need one: their jobs live in the server's memory for a few minutes, and nothing about them is kept. This is the proposal for PostgreSQL, to be built with migrations when accounts arrive in Phase 6.

All tables have `id uuid` and `created_at timestamptz`. Times are UTC. Money is stored as whole minor units (cents, poisha) with a currency code.

## Accounts

| Table | Main columns |
|---|---|
| `users` | email (unique), password_hash, email_verified_at, role (`user`, `support`, `admin`), status, locale |
| `sessions` | user_id, token_hash, expires_at, revoked_at |
| `api_keys` | user_id, name, prefix, key_hash, last_used_at, revoked_at |
| `audit_log` | actor_id, action, target_type, target_id, details jsonb. Append only |

## Files and jobs

| Table | Main columns |
|---|---|
| `folders` | user_id, parent_id, name |
| `files` | user_id, folder_id, name, storage_key, size_bytes, page_count, mime_type, favorite, **delete_after** |
| `jobs` | user_id, tool, status (`queued`, `running`, `done`, `failed`, `cancelled`), options jsonb, attempts, error_code, started_at, finished_at |
| `job_files` | job_id, file_id, role (`input`, `output`) |
| `workflows` | user_id, name, steps jsonb |

`options` must never contain a document password.

## Plans and usage

Limits are data, so an administrator can change them without a code change.

| Table | Main columns |
|---|---|
| `plans` | code (`free`, `premium`), name, active |
| `plan_prices` | plan_id, interval (`month`, `year`, `once`), currency, amount, active |
| `plan_limits` | plan_id, key (`ocr.pages`), period (`day`, `month`, `each`), max_value (null = no limit). Unique on plan, key, period |
| `plan_features` | plan_id, feature (`ocr`, `batch`, `ai.chat`) |
| `usage_counters` | user_id, key, period_start, used. Unique on user, key, period_start |
| `usage_events` | user_id, job_id, key, amount |

**Reserving usage.** One statement adds to `usage_counters` only if the total stays within the limit, before the job is queued. If the job fails, the amount is given back. Checking and adding in one statement stops two simultaneous requests from both passing.

## Payments

| Table | Main columns |
|---|---|
| `subscriptions` | user_id, plan_id, price_id, status (`active`, `past_due`, `grace`, `cancelled`, `expired`), current_period_end, cancel_at_period_end, provider, provider_ref |
| `subscription_history` | subscription_id, from_status, to_status, from_plan_id, to_plan_id, actor_id, reason |
| `payments` | user_id, subscription_id, provider, provider_ref (unique per provider), amount, currency, status (`pending`, `paid`, `failed`, `refunded`) |
| `webhook_events` | provider, event_id (unique per provider), payload jsonb, processed_at |
| `coupons` | code, percent_off or amount_off, max_uses, expires_at |
| `coupon_uses` | coupon_id, user_id, subscription_id |

The unique `event_id` stops a repeated webhook from being processed twice.

## AI

| Table | Main columns |
|---|---|
| `conversations` | user_id, title |
| `conversation_files` | conversation_id, file_id |
| `messages` | conversation_id, role, content, citations jsonb (file, page, excerpt), tokens_in, tokens_out |
| `document_chunks` | file_id, page, content, embedding. Deleted with the file |

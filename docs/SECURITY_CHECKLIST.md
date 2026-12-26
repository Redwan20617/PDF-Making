# Security checklist

"Not needed yet" means there's nothing to protect today, because no file or account reaches a server. Each must be done before the feature that needs it opens.

## Requirements from the brief

| # | Item | State |
|---|---|---|
| 1 | HTTPS everywhere | At deployment |
| 2 | Secure authentication | Phase 6 |
| 3 | Role-based access control | Phase 6 |
| 4 | File signature validation | **Done in the browser.** Server check needed in Phase 2 |
| 5 | Upload size limits | **Done in the browser** (200 MB, plus a file or page count for each tool). Server limit needed in Phase 2 |
| 6 | File type restrictions | **Done in the browser.** Server check needed in Phase 2 |
| 7 | Malware scanning | Not needed yet; Phase 2 decision |
| 8 | Rate limiting | Phase 2, with the first API |
| 9 | Secure temporary storage | Phase 2 |
| 10 | Private file permissions | Phase 2 |
| 11 | Short-lived signed download links | Phase 2 |
| 12 | Processing timeouts | Phase 2 |
| 13 | Resource isolation | Phase 2 |
| 14 | Secret management | No secrets exist. `.env*` files are ignored by Git |
| 15 | CSRF protection | Phase 6 |
| 16 | XSS prevention | **Partly done.** React escapes output and a content security policy is set. The policy still allows inline scripts, which Next.js needs on static pages |
| 17 | SQL injection prevention | Phase 2; parameterized queries only |
| 18 | Audit logging | Phase 6 |
| 19 | Automatic temporary-file cleanup | Phase 2 |
| 20 | Account-level document deletion | Phase 6 |

## In place today

- The content security policy only allows connections to our own address, so page code can't use `fetch` or similar to send a document to another site.
- Every browser test fails if the page contacts another server or sends anything to ours.
- **Removed pages are really removed.** New files take only what the kept pages use: no hidden page copies, links, form values, pictures or fonts from the others. Tests search every object in the output for the removed content. If a page's contents can't be read with certainty, the tool keeps everything and tells the visitor. This isn't redaction: it removes whole pages, not text within a page.
- **Passwords stay in the browser.** They're used in memory and never sent, stored or logged. Protect PDF uses AES-256 and refuses to offer a file that opens without its password.
- **Remove Metadata deletes, it doesn't hide.** A test plants names in seven places, including an unused object and a photo's camera details, and searches every object in the output for them.
- Security headers: `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, no framing.
- `npm audit`: no known vulnerabilities on 26 December 2026.

## Before the first upload is accepted

- [ ] Parse files only in workers with no network access and limits on time, memory, pages and unpacked size (decompression and ZIP bombs)
- [ ] Generate storage names ourselves; never use a visitor's file name as a path
- [ ] Test that one user can't read another's file, job or download link
- [ ] Keep passwords and document contents out of logs and job records
- [ ] Delete files on a schedule, and test that it happens
- [ ] Turn off macros and external links in LibreOffice

## Before the first payment

- [ ] Verify webhook signatures and ignore repeats
- [ ] Test calling Premium features directly through the API as a Free user, and with an expired plan
- [ ] Record every manual change to a subscription in the audit log

## Statements we must not make

End-to-end encryption, legally binding signatures or compliance with a named standard, until the work behind each is done and checked.

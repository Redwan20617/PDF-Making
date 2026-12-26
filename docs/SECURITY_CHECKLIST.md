# Security checklist

One tool, Compress PDF, sends files to a server. There are no accounts. Each item must be done before the feature that needs it opens.

## Requirements from the brief

| # | Item | State |
|---|---|---|
| 1 | HTTPS everywhere | At deployment |
| 2 | Secure authentication | Phase 6 |
| 3 | Role-based access control | Phase 6 |
| 4 | File signature validation | **Done** in the browser and on the server |
| 5 | Upload size limits | **Done.** 200 MB in the browser, 100 MB on the server, plus a file or page count for each tool |
| 6 | File type restrictions | **Done** in the browser and on the server |
| 7 | Malware scanning | Not done, and not needed while a file only goes back to the visitor who sent it. Needed before files can be shared or stored (Phase 6) |
| 8 | Rate limiting | **Done,** for each address and for the whole server. Needs a trusted proxy at deployment, see `backend/README.md` |
| 9 | Secure temporary storage | **Done.** Private folders with random names. Disk encryption depends on the host |
| 10 | Private file permissions | **Done.** Every job has its own secret key |
| 11 | Short-lived signed download links | **Not used.** There are no links: a download needs the job's key, sent in a header, so it can't leak through an address |
| 12 | Processing timeouts | **Done.** Three minutes for a file, five for an upload |
| 13 | Resource isolation | **Partly done.** Each file gets its own program with limits on time, memory and output, and no internet. All of them run as the same user, see below |
| 14 | Secret management | No secrets exist. `.env*` files are ignored by Git |
| 15 | CSRF protection | Phase 6 |
| 16 | XSS prevention | **Partly done.** React escapes output and a content security policy is set. The policy still allows inline scripts, which Next.js needs on static pages |
| 17 | SQL injection prevention | Not needed until there's a database. Parameterized queries only |
| 18 | Audit logging | Phase 6 |
| 19 | Automatic temporary-file cleanup | **Done.** After use, after 30 minutes without the visitor, and at every restart |
| 20 | Account-level document deletion | Phase 6 |

## In place today

- The content security policy only allows connections to our own address, so page code can't use `fetch` or similar to send a document to another site.
- Every browser test fails if the page contacts another server or sends anything to ours. Only the Compress PDF tests may upload, and only to its address.
- **Removed pages are really removed.** New files take only what the kept pages use: no hidden page copies, links, form values, pictures or fonts from the others. Tests search every object in the output for the removed content. If a page's contents can't be read with certainty, the tool keeps everything and tells the visitor. This isn't redaction: it removes whole pages, not text within a page.
- **Passwords stay in the browser.** They're used in memory and never sent, stored or logged. Protect PDF uses AES-256 and refuses to offer a file that opens without its password.
- **Remove Metadata deletes, it doesn't hide.** A test plants names in seven places, including an unused object and a photo's camera details, and searches every object in the output for them.
- Security headers: `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, no framing.
- `npm audit`: no known vulnerabilities on 26 December 2026.

## The server, checked by tests

- One visitor can't read, download or delete another's job. A wrong key gets the same answer as a job that doesn't exist.
- A picture that unpacks to 2 GB can't exhaust the server.
- Cancelling, leaving during an upload, and restarting all delete the files. Cancelling also stops the work.
- The browser never sends the file's name, and never uploads a file that is locked or damaged.
- The program that opens files has no network access. Checked by hand in the containers too: the server can't reach the internet and can't be reached from outside.
- If compression would change a page's colors, the pictures are left alone.

**Remaining risk.** If a hostile PDF found a security hole in qpdf, PDFium or Pillow, it could read other files being compressed at that moment. It couldn't send them to the internet, but it could put them in its own result. Update these three libraries quickly when they publish security fixes, and give each file its own container or user before the site stores documents.

## Before the first upload is accepted from the public

- [x] Parse files only in workers with limits on time, memory and pages, and no way to the internet
- [x] Generate storage names ourselves; never use a visitor's file name as a path
- [x] Test that one visitor can't read another's file or job
- [x] Keep document contents and file names out of logs
- [x] Delete files on a schedule, and test that it happens
- [ ] Hosting with HTTPS, a trusted proxy and a private network, as described in `backend/README.md`
- [ ] A privacy policy that a lawyer has read. The page on the site describes what happens, but isn't a policy

## Before Office conversion opens

- [ ] Turn off macros and external links in LibreOffice

## Before the first payment

- [ ] Verify webhook signatures and ignore repeats
- [ ] Test calling Premium features directly through the API as a Free user, and with an expired plan
- [ ] Record every manual change to a subscription in the audit log

## Statements we must not make

End-to-end encryption, legally binding signatures or compliance with a named standard, until the work behind each is done and checked.

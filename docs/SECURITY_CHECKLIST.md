# Security checklist

Three tools send files to a server, where there is one: Word, Excel and PowerPoint to PDF. Without a server, they work on the visitor's device. OCR PDF, Bangla OCR, Image to Text, Compress PDF, PDF to Word, Excel and PowerPoint, and Scanned PDF to Word and Excel work on the visitor's device, with programs and data from our own address. The Python packages for the last five are fetched from PyPI and jsDelivr when the site is built, and refused if their fingerprint isn't the one in our code. There are no accounts. Each item must be done before the feature that needs it opens.

## Requirements from the brief

| # | Item | State |
|---|---|---|
| 1 | HTTPS everywhere | **Ready.** The live setup in `docs/GO_LIVE.md` gets its own certificate, sends every visitor to HTTPS, and tells browsers to stay there |
| 2 | Secure authentication | Phase 6 |
| 3 | Role-based access control | Phase 6 |
| 4 | File signature validation | **Done** in the browser and on the server |
| 5 | Upload size limits | **Done.** 200 MB in the browser, 100 MB on the server, plus a file or page count for each tool |
| 6 | File type restrictions | **Done** in the browser and on the server |
| 7 | Malware scanning | Not done, and not needed while a file only goes back to the visitor who sent it. Needed before files can be shared or stored (Phase 6) |
| 8 | Rate limiting | **Done,** for each address and for the whole server. The live setup passes on the real address: of 70 uploads that each claimed another address, 10 were refused, as they should be |
| 9 | Secure temporary storage | **Done.** Private folders with random names. Disk encryption depends on the host |
| 10 | Private file permissions | **Done.** Every job has its own secret key |
| 11 | Short-lived signed download links | **Not used.** There are no links: a download needs the job's key, sent in a header, so it can't leak through an address |
| 12 | Processing timeouts | **Done.** Three minutes for a file, eight for reading a scan, five for an upload |
| 13 | Resource isolation | **Done.** Each file gets its own program with limits on time, memory and output, no network, and access to its own folder only. See the remaining risk below |
| 14 | Secret management | No secrets exist. `.env*` files are ignored by Git |
| 15 | CSRF protection | Phase 6 |
| 16 | XSS prevention | **Partly done.** React escapes output and a content security policy is set. The policy still allows inline scripts, which Next.js needs on static pages |
| 17 | SQL injection prevention | Not needed until there's a database. Parameterized queries only |
| 18 | Audit logging | Phase 6 |
| 19 | Automatic temporary-file cleanup | **Done.** After use, after 30 minutes without the visitor, and at every restart |
| 20 | Account-level document deletion | Phase 6 |

## In place today

- The content security policy only allows connections to our own address, so page code can't use `fetch` or similar to send a document to another site.
- **Web pages that visitors turn into PDFs can't do anything.** HTML to PDF takes out programs, frames and every address on another website, then opens the page in a sealed frame: no scripts, and a policy of its own that loads nothing from elsewhere. A test tries 23 ways of reaching another server and expects none to arrive.
- **Word files can't do anything either.** Word to PDF turns the file into a web page of its own making and opens it in the same sealed frame. Every value from the file is checked or escaped before it's used, linked pictures are never loaded, and only web and email links are kept. Files that unpack to more than 500 MB are refused. A test puts addresses and scripts in more than 40 places and expects nothing to load or run.
- **Charts in Office files go the same way.** Their texts, fonts and colors are checked or escaped, and their numbers are limited, so a hostile chart can't run a script or keep the browser busy forever. A test puts scripts in them, and 40 files with random wrong numbers were converted by hand.
- **Excel files neither.** Excel to PDF shares that code. Formulas and macros never run: only the results stored in the file are shown. A test uses a file with addresses and scripts in its texts, formats, links and drawings, and with cells joined over a million rows. PDFs of more than 2,000 pages are refused.
- **PowerPoint files neither.** PowerPoint to PDF shares that code too. Texts are laid out in the sealed frame, and shapes are drawn from numbers only. Links that run a program or open a file on the device are left out. A test uses a file with addresses and scripts in its texts, names, colors, sizes, links and pictures.
- Every browser test fails if the page contacts another server or sends anything to ours. Only the tests of tools that use our server may upload, and only to its address.
- **Removed pages are really removed.** New files take only what the kept pages use: no hidden page copies, links, form values, pictures or fonts from the others. Tests search every object in the output for the removed content. If a page's contents can't be read with certainty, the tool keeps everything and tells the visitor. This isn't redaction: it removes whole pages, not text within a page.
- **Changed and deleted words leave the page.** The editor takes the old words out of the page's contents, along with the copy stored for searching, and deletes the old contents from the file. A test searches every object for them. This isn't redaction either: the same words can stand elsewhere, such as in bookmarks. The page says so, and the editor warns that a shape only covers what's under it.
- **Redacted content is deleted, not covered.** Covered pages are built again from a picture with the boxes in it, in a new document. A test plants a name in the text, a hidden copy of it, a form field, a comment, a link, a picture that all pages list, a small preview, private app data, the title, bookmarks, tags and an attachment, then searches every object in the output for it. The tool also refuses to offer a file with text left on a covered page.
- **Redact doesn't promise to find everything.** It says which pages search can't read, and asks people to look through the new file before they share it.
- **Old answers and deleted fields leave the file.** After a form is filled in or changed, everything that's no longer used is deleted from it. A test plants answers, replaces one and deletes the other, and searches every object in the output for them.
- **Deleted links and attached files leave the file.** A removed attachment goes from the list, the page, its pop-up and every place that names it, and its contents are deleted. Tests search every object in the output for them.
- **Links can only open a website, an email or a phone call, or a page of the same PDF.** Typed addresses that would run a script or open a file are refused.
- **Checking signatures never says more than it knows.** The page says that it can't confirm who signed. A signature that covers only part of the file is reported as such, and the version that was signed can be saved. Tests use files signed with OpenSSL: unchanged, changed by one letter, added to, and with something hidden in the gap.
- **Nothing in a Markdown file runs or is fetched.** Its HTML is taken apart for its words only, pictures aren't loaded, and only links to websites, email addresses, phone numbers and headings are kept.
- **Pages and e-books made from a PDF contain no scripts,** and the preview of an HTML page is shown in a closed frame.
- **Attached files are never opened here.** They're only saved, with any folder names taken off, and the page warns that they can be harmful.
- **Cropping doesn't pretend to remove anything.** The page and the result say that what's cut off is hidden and can be brought back.
- **Scripts in a form never run here.** Our code reads fields and answers only. Scripts already in the file stay in it, for the apps that people use later, and the page says so.
- **Form templates stay in the browser.** They're kept in its local storage: names, places and settings of fields, never answers or anything else from the PDF. What comes back from there is checked before it's used.
- **Passwords stay in the browser.** They're used in memory and never sent, stored or logged. Protect PDF uses AES-256 and refuses to offer a file that opens without its password.
- **Remove Metadata deletes, it doesn't hide.** A test plants names in seven places, including an unused object and a photo's camera details, and searches every object in the output for them.
- Security headers: `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, no framing.
- `npm audit`: no known vulnerabilities on 27 December 2026.

## The server, checked by tests

- One visitor can't read, download or delete another's job. A wrong key gets the same answer as a job that doesn't exist.
- A picture that unpacks to 2 GB can't exhaust the server.
- Cancelling, leaving during an upload, and restarting all delete the files. Cancelling also stops the work.
- The browser never sends the file's name, and never uploads a PDF that is locked or damaged.
- The program that opens files has no network access. Checked by hand in the containers too: the server can't reach the internet and can't be reached from outside.
- **The program that opens a file can't read any other.** Linux closes off every folder except its own, the installed programs and the fonts (Landlock, in `sandbox.py`). Other visitors' files, the server's settings and passwords, and even the list of folders are refused. This holds for every program it starts, and in the containers.
- **Office files can't fetch anything.** Macros are off and links to other files and websites are blocked. Test files try to pull in a text, a picture and a spreadsheet from the server in seven ways, and get nothing.
- An Office file that unpacks to more than 500 MB is refused before LibreOffice sees it. So is a file whose contents don't match the tool.
- Cancelling also stops LibreOffice and Tesseract.
- **Tesseract never opens a visitor's file.** It gets pictures of the pages that we drew, inside the same fence as every other program. The text that was read needs the job's key, and is deleted with the job.
- **Text from a PDF can't become a formula.** A cell that starts with `=`, `+`, `-` or `@` stays text in the Excel file, so a hostile PDF can't make a spreadsheet run something. Links are only kept if they start with http, https, mailto or tel.
- The preview of a new Office file needs the same key as the file, and is deleted with it.
- When a program fails in an unexpected way, the log gets the kind of error and the line of our code, never words from the document.
- If compression would change a page's colors, the pictures are left alone.

**Remaining risk.** A hostile file that found a security hole in LibreOffice, qpdf, PDFium, Pillow or Tesseract would be stuck in its own folder, with no network. To go further it would also need a hole in Linux itself. LibreOffice is by far the largest of these programs. Rebuild the container at least once a month, and at once when one of them publishes a security fix. The file fence needs Linux 5.13 or newer; the server warns at start if it's missing, and must not be open to the public without it.

## Before the first upload is accepted from the public

- [x] Parse files only in workers with limits on time, memory and pages, and no way to the internet
- [x] Generate storage names ourselves; never use a visitor's file name as a path
- [x] Test that one visitor can't read another's file or job
- [x] Keep document contents and file names out of logs
- [x] Delete files on a schedule, and test that it happens
- [x] A setup with HTTPS, a trusted proxy, and a server that can reach neither the internet nor the machine it runs on (`docs/GO_LIVE.md`)
- [ ] A host that runs it, checked as that guide says
- [ ] A privacy policy that a lawyer has read. The page on the site describes what happens, but isn't a policy

## Before Office conversion opens

- [x] Turn off macros and external links in LibreOffice
- [x] Keep each file's program away from all other files

## Before the first payment

- [ ] Verify webhook signatures and ignore repeats
- [ ] Test calling Premium features directly through the API as a Free user, and with an expired plan
- [ ] Record every manual change to a subscription in the audit log

## Statements we must not make

End-to-end encryption, legally binding signatures or compliance with a named standard, until the work behind each is done and checked.

# Project status

Last updated: 26 December 2026

| Phase | State |
|---|---|
| 0. Project audit | Done |
| 1. Design and foundation | Done |
| 2. Core PDF tools | 1 of 12 done (Merge PDF) |
| 3 to 9 | Not started |

## Phase 0: audit

The repository held one commit with a one-line README. There was no frontend, backend, database, authentication, API, PDF code, deployment setup or dependency to review, so nothing could be reused, broken or replaced.

| Question | Finding |
|---|---|
| Technology in use | None. The stack in the brief can be adopted without a migration. |
| Working or broken features | None |
| Security concerns | The repository is **public**, so all code and planning documents are readable by anyone. It has no licence file. |
| Licensing risk | **PyMuPDF** (named in the brief) is AGPL-3.0 or paid commercial. Ghostscript is licensed the same way. Using either in a closed-source service needs a paid licence or publishing the service's source. See the alternatives in TECHNICAL_ARCHITECTURE.md. |

## Phase 1: what was built

- **Brand:** working name Potro (from পত্র, "leaf" or "document"), logo, colors, Geist type, Lucide icons. The name is set in `frontend/lib/site.ts`.
- **Design system:** all 20 component types from the brief. See them at `/design-system`.
- **Pages:** homepage (11 sections), tool directory with search and category filter, 10 category pages, 79 tool pages, pricing, privacy, developers, log in, 404 and error pages.
- **Merge PDF:** first real tool, and the pattern for the rest. Previews, drag or arrow-button ordering, limits, real progress, cancel, output check, download.
- **Search basics:** per-page titles, descriptions and canonical links, sitemap, robots.txt, structured data on live tools. Unfinished tool pages are kept out of search engines.
- **Database changes:** none. **APIs created:** none.

## Test results

`npm test`: 25 passed, 1 skipped (mouse dragging, on the phone profile). Run on Chromium, desktop and phone sizes.

Checked by hand:

| Check | Result |
|---|---|
| Merge four files, about 196 MB in total | 1.9 s, longest freeze 0.12 s (cloud machine, desktop Chromium) |
| Cancel during that merge | Returned to the file list in 0.3 s |
| Bangla PDF with conjuncts | Preview correct; the merged file opened in a second PDF library (pypdf) |

## Known limitations

- Merge drops **bookmarks and fillable form fields**. The tool warns before merging. Links are kept.
- Password-protected PDFs can't be merged until the password is removed.
- Not tested in Safari or Firefox, or on a real phone. Large files may exceed a phone's memory.
- The interface is English only. The language menu shows Bangla as "Soon".
- Terms of Service, Help Center, Contact, cookie and retention policies aren't written. They need business details and a lawyer.
- Not deployed anywhere.

## Open decisions

1. **Limits on browser tools.** Tools that run in the browser can't have a daily limit that holds, because no server sees them. Recommended: keep them free and unlimited, and charge for tools that need a server.
2. **Brand name.** A quick web search found no PDF product called Potro. That isn't a trademark or domain check.
3. **Repository visibility.** Public today.
4. **Homepage headline.** "Everything You Need to Work Smarter with PDFs" is close to iLovePDF's "Every tool you need to work with PDFs in one place" and Smallpdf's "work smarter with documents". A headline about privacy or Bangla would be more distinctive.

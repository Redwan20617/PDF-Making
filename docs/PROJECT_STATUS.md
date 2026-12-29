# Project status

Last updated: 29 December 2026

| Phase | State |
|---|---|
| 0. Project audit | Done |
| 1. Design and foundation | Done |
| 2. Core PDF tools | Done. All 12 priority tools work, and Change Page Size and Grayscale PDF as well |
| 3. Conversion and editing | In progress. Parts 1 to 7 are done: Word, Excel and PowerPoint to PDF and back, the PDF editor with annotations, fillable forms, page tools, Redact PDF, and signing, checking, comparing and repairing, and web pages and Word, Excel and PowerPoint files to PDF in the browser. Left: PDF/A, which needs a server |
| 4. OCR and extraction | Parts 1 to 4 are done: OCR PDF, Bangla OCR, Image to Text, PDF to Text, Scanned PDF to Word and Excel, PDF to Markdown, HTML, EPUB, JSON and CSV, extracting tables, images and links, and Bijoy to Unicode |
| 5 to 8 | Not started |
| 9. Production readiness | Started: the browser tools are public at https://redwan20617.github.io/PDF-Making/. The setups for a free Cloudflare account and a rented server are ready too |

71 of 80 tools work. All of them can run in the browser, so none needs a rented server. The other nine can't be made without AI (six), accounts (one) or new server work (two), see "What's left".

## Latest: text goes on to the next page when a page is full

In the PDF Editor, text could only move down until its page was full. After that, words covered other words. Now what doesn't fit goes on at the top of the next page, below its header, and that page's text moves down as well.

- **Row by row.** A paragraph can start on one page and end on the next. While someone types over the end of a page, the cursor goes along.
- **New pages only where they're needed:** after the last page, or where the next page starts something new, such as a chapter. They repeat the header, the background and the watermark, but have no page number.
- **What stays on its page:** headers, footers, page numbers, footnotes and watermarks. The editor finds them by comparing a page with the two before and the two after it.
- **What goes along:** pictures, tables that fit on one page, links, form fields, comments, and what was added in the editor, such as highlights. What someone moves by hand stays on the page where they put it.
- Everything comes back when the text gets shorter, and added pages go away. It's part of the same step, so undo works too. The page on the screen is drawn from what is saved.
- **Pages with columns, a large table that got a longer cell, scans and very busy drawings aren't divided.** There, text moves down as far as there's room, and the editor says when words may cover others, as before.
- **Files created:** `frontend/lib/body.ts` (finds the text between the header and the footer), `frontend/lib/spread.ts` (works out what is on which page).
- **Files changed, mainly:** `frontend/lib/editor.ts`, `editing-state.ts`, `flow.ts`, `type.ts` and `live-tools.ts`, `frontend/lib/pdf/page-pictures.ts`, `editing.ts` and `edit.ts`, `frontend/components/tools/editor/`, `frontend/bangla/`.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none.
- **Tested:** new tests for finding the text of a page, for going on and coming back, for added pages, for things that are moved by hand, and for typing over the end of a page, at phone and computer sizes. The whole version for the live site: 482 passed, 4 skipped on purpose. The version with our server: 450 passed, 48 skipped, because they are for the browser version or only for one screen size.
- **Also checked:** about 277,000 random steps of typing, adding, moving and undoing: no rows covered each other, got lost or were there twice, and everything came back to its place. In 38 sample PDFs a paragraph got 300 words longer: the page in the editor and in the saved file were the same, and no words were missing in Chrome's PDF viewer. In four files with a warning, Poppler leaves out words that hang off the page, as before. Search, highlights, turning, moving and deleting pages, and choosing several things were tried on text that had moved. In a file with bookmarks, links, a form field and page labels, all of them were kept.
- **Long files:** typing takes about 9 ms for a letter in most files. In a book of 424 pages in which every page has to move, it's about 90 ms, and saving takes 15 seconds instead of 7.
- **Not checked:** a real phone, Safari and Firefox, and the new files in Adobe Acrobat.
- **On the live site since 29 December 2026.** All tests of the browser tools passed there (482 passed, 4 skipped on purpose), and a Bangla letter was made longer than its page on a computer size and a phone size.
- **Fixed after that, and live since the same day: rows that jumped.** When a word needs a font that the browser still has to fetch, rows could break at other places once it arrived. What's below only followed after the next click, so it jumped by a row. Now it follows at once, and saving waits for the fonts. The saved file was right before as well. A new test lets the fonts arrive late; it fails on the version without this change. After it, the version for the live site: 484 passed, 4 skipped on purpose. The version with our server: 452 passed, 48 skipped. On the live site itself: 484 passed, 4 skipped on purpose.
- **Known limits:** see "Known limitations" below.

## Before that: the page makes room when a paragraph grows

In the PDF Editor, a paragraph that got longer covered what was under it. Now everything below it on the page moves down, and back up when the paragraph gets shorter again.

- **What moves:** text, pictures, lines, tables, links, form fields, comments, and what was added in the editor. The frame of a table gets longer when text inside it does.
- **What stays:** what's above or beside the paragraph, another column with running text, page numbers and footers. What stands below both columns moves.
- **When the page is full,** things stop above the footer, and the editor says that some words may cover others. Since then, most pages go on to the next one (see above).
- It's part of the same step, so undo brings everything back. The page on the screen is drawn from what is saved.
- **Also fixed: wrong letters in some Bangla files.** Some PDFs don't say what all of their letters mean. The editor guessed, so a "হ" could appear for each space that was typed. Letters without a meaning aren't used to write anymore, and they keep their width. An invisible joining mark showed as a "6" while typing. Justified rows with very wide gaps open as one text now, also when the rows next to them are stored in several pieces.
- **Also fixed: two commands could touch.** In a PDF that leaves out the spaces between its commands, a changed command could stick to the one before it. Our viewer forgives that, but others leave the text out. `swap` in `content.ts` now puts a space between them. Changing text and pictures, Grayscale PDF and OCR PDF all go through it.
- **Also fixed: a click could get lost.** Right after a picture of the PDF was changed, a click on it did nothing if the page was drawn again before the mouse button was let go.
- **Files created:** `frontend/lib/flow.ts`.
- **Files changed, mainly:** `frontend/lib/pdf/page-pictures.ts`, `content.ts`, `read-page.ts`, `paragraphs.ts`, `editing.ts` and `edit.ts`, `frontend/lib/editing-state.ts`, `frontend/components/tools/editor/`, `frontend/lib/live-tools.ts`, `frontend/bangla/`.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none.
- **Tested:** new tests for what moves and how far, for the changed page contents, for a turned and cropped page, for a full page, and for letters without a meaning, at phone and computer sizes. The whole version for the live site: 474 passed, 4 skipped on purpose. The version with our server: 442 passed, 48 skipped, because they are for the browser version or only for one screen size.
- **Also checked:** one or two paragraphs per page were made longer in the sample PDFs, and all 181 pictures of before and after were looked at. The longest texts of the first page of 119 sample PDFs were moved there and back again: 117 pages look the same as before, and the other two are the same two as last time. 122 files in which a paragraph got longer were drawn by Chrome's PDF viewer and by Poppler too: both show the same as the editor. In one of them Poppler lacks a font, as before the change. With the new rule for justified rows, texts are grouped as before in all sample PDFs but one, where it's better.
- **Not checked:** a real phone, Safari and Firefox, and the new files in Adobe Acrobat.
- **On the live site since 29 December 2026.** There, all 168 addresses in the sitemap open. On the English page at computer size and the Bangla page at phone size, a paragraph of a Bangla notice was made longer, and the saved files were right in Chrome's PDF viewer and in Poppler. All tests for the browser version were run there too: 474 passed, 4 skipped on purpose.
- **Known limits:** see "Known limitations" below.

## Earlier: whole paragraphs, pictures and several things at once in the PDF Editor

The PDF Editor changed one line at a time and couldn't touch pictures that were in the PDF already. Its tool "Edit text" is now "Edit PDF".

- **Whole paragraphs.** Click one and type. The words go on to the next row and keep their font, size, color and alignment, justified text included. Alignment and line spacing can be set, and a handle makes the paragraph wider or narrower.
- **Pictures that are in the PDF.** Move, resize, replace, copy or delete them. A moved picture stays in front of and behind the same things as before. The data of a deleted or replaced picture leaves the file too, unless another page uses it.
- **Several things at once.** Hold Shift and click, or drag a box around them. On a phone, "Select several" does the same. Then move, line up, copy or delete them together. That works for the PDF's own words and pictures and for what was added, and it's one step to undo.
- **Files created:** `frontend/lib/pdf/paragraphs.ts`, `frontend/lib/pdf/page-pictures.ts`.
- **Files changed, mainly:** `frontend/lib/editor.ts`, `editing-state.ts`, `type.ts` and `live-tools.ts`, `frontend/lib/pdf/edit.ts`, `editing.ts`, `read-page.ts` and `content.ts`, `frontend/components/tools/editor/`, `frontend/bangla/`.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none.
- **Tested:** new tests for typing in paragraphs, for finding and changing pictures, and for groups, at phone and computer sizes. The whole version for the live site: 460 passed, 4 skipped on purpose. The version with our server: 428 passed, 48 skipped, because they are for the browser version or only for one screen size.
- **Also checked:** in 118 sample PDFs, the longest texts of the first page were moved there and back and saved. 116 pages look the same as before. On the other two, words that were hidden under something came to the front. 150 pictures from the sample PDFs, each left alone, deleted, moved, made smaller, replaced and copied: left alone, the page is the same to the pixel, and nothing outside the picture's own box ever changed. 16,000 random steps of choosing, moving, deleting and undoing lost or doubled nothing. Finger gestures were tried with a phone's touch events in Chrome.
- **Not checked:** a real phone, Safari and Firefox, and the new files in Adobe Acrobat.
- **On the live site since 29 December 2026.** There, all 168 addresses in the sitemap open. On the English page at computer size and the Bangla page at phone size, a paragraph was changed, two lines were deleted together and the logo was moved, and the saved files were right. All tests for the browser version were run there too: 460 passed, 4 skipped on purpose.
- **Known limits:** see "Known limitations" below.

## Earlier: Bijoy to Unicode

A new tool, and the first that isn't in the brief's list. Many offices, schools and courts in Bangladesh have Word files typed with Bijoy, in a font such as SutonnyMJ. Without that font, such text looks like "evsjv‡`k". The tool turns it into normal Bangla, in the browser, with no upload.

- **Word files, up to 20 at a time.** Only text in an old font changes. English words, tables, pictures, colors and sizes stay. You choose the new font: Nirmala UI, which is part of Windows, or SutonnyOMJ, Nikosh, SolaimanLipi or Kalpurush.
- **Pasted text** changes while you look at it.
- **PDFs** go through PDF to Word first. The tools that meet an old font (Office to PDF, PDF to Office, Bangla OCR and the Font Inspector) now point here.
- **The result says what to look at:** lines that can break elsewhere, page and list numbers that only the old font made Bangla, and old text in charts or WordArt, which stays as it is.
- **Files created:** `frontend/lib/bijoy.ts`, `frontend/lib/bijoy-word.ts`, `frontend/components/tools/bijoy-tool.tsx`, `frontend/tests/bijoy.spec.ts`.
- **Files changed, mainly:** `frontend/lib/office-file.ts`, `tools.ts` and `live-tools.ts`, `frontend/components/tools/convert-each.tsx` and the three tools that use it, `frontend/bangla/`.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none.
- **Tested:** five new tests, at phone and computer sizes: known sentences, a Word file that keeps everything but its old letters, several files with errors, the Bangla page, and pasted text. The whole version for the live site: 446 passed, 4 skipped on purpose. The version with our server: 414 passed, 48 skipped, because they are for the browser version or only for one screen size.
- **Also checked:** the Bangla words of our own site were written the old way by a test program and read back: all 1,661 came out right. 49 real Word files whose fonts were renamed to SutonnyMJ: all 5,898 paragraphs came out as expected, nothing else in the files changed, and LibreOffice opened all of them. An old-style office letter was drawn correctly, and so was the way from a PDF through PDF to Word. A file with 1,500 such letters takes about 6 seconds.
- **Not checked:** a document that someone really typed with Bijoy, because we have none, and the SutonnyMJ font itself, which we don't have either. The tables of letters come from what is known about the font. Also Microsoft Word, a real phone, Safari and Firefox.
- **On the live site since 28 December 2026.** There, all 168 addresses in the sitemap open, the letter came out right on the English and the Bangla page at phone size, and all tests for the browser version were run: 446 passed, 4 skipped on purpose.
- **Known limits:** only fonts of the Bijoy family. Old Excel, PowerPoint and TXT files have to be pasted as text. Pasted English turns into Bangla letters too.

## Earlier: long PDFs to Word, and Unlock PDF without the owner's password

Two problems that were reported from the live site.

**PDF to Word stopped, or gave only a part, with files of about 500 pages.** It never stopped on our machine, which has 16 GB, but two things explain it. The tool took at most 200 pages at a time. And it got slower with every picture, while it kept each page open in memory until the end.

- **Now up to 1,000 pages at a time,** in PDF to Word, Excel and PowerPoint. The whole file is chosen when it isn't longer.
- **Less memory and time.** Only one page is open at a time, and each picture is stored directly. A book of 500 pages with a photo on each (107 MB) took 102 seconds instead of 211, side by side in Chrome on our cloud machine, and the browser tab used 1.1 GB instead of 2.4. By itself it takes 88 seconds. A report with 250 tables takes about 53 seconds, and 500 pages of Bangla about two minutes. Phones and older computers need longer.
- **The page says how far it is while it writes,** and asks to keep it open. On a phone the screen stays on while a tool works, in all tools, because a phone that goes to sleep stops the work.

**Unlock PDF asked for the owner's password when a file opens but can't be printed, copied or changed.** Hardly anyone has that password, so the tool was useless for the most common case. Now it isn't needed: the page says that the owner set limits, and that you should remove them only if the file is yours or you have permission. A file that needs a password to open still needs it.

- **Also fixed:** a password with letters such as ক or é didn't open files with one older kind of protection.
- **Files created:** `frontend/tests/locked-in-bangla.pdf`.
- **Files changed, mainly:** `backend/app/reader.py`, `word.py`, `pages.py` and `worker.py`, `frontend/components/tools/single-pdf.tsx`, `security-tools.tsx`, `pdf-to-office-tool.tsx` and `job.tsx`, `frontend/lib/pdf/document.ts` and `to-office.ts`, `frontend/lib/limits.ts` and `live-tools.ts`, `frontend/bangla/`.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none. Our server's own limit for this work, which the site doesn't use, stays at 200 pages.
- **Tested:** new tests for a PDF of 250 pages, a PDF with only restrictions and a password in Bangla, at phone and computer sizes, and one for pictures on many pages. The whole version for the live site: 429 passed, 3 skipped on purpose. The version with our server: 397 passed, 47 skipped, because they are for the browser version or only for one screen size. The server's own tests: 120 passed.
- **Also checked:** 295 sample PDFs give the same Word files as before, and 50 of them the same Excel and PowerPoint files. Books of 500 pages gave Word files of 500 pages in LibreOffice, with every photo and table. 1,000 pages took 110 seconds in English and 235 seconds in Bangla. 100 locked files, in eight kinds of protection and 30 of them slightly damaged: all open with their password except three whose end is missing, and the pages look the same as before.
- **Not checked:** a real phone, Safari and Firefox. A phone with little memory can still stop with a very large file. Then fewer pages at a time help.
- **On the live site since 28 December 2026.** There, all 166 addresses in the sitemap open, 500 pages became a Word file with all 250 tables in 46 seconds, and a restricted PDF was unlocked on the English and the Bangla page at phone size. All tests for the browser version were run there too: 428 passed, 3 were skipped on purpose, and one failed because a download on the way to our test machine probably dropped. That one then passed 12 times out of 12.
- **Found by that failure:** when a font or a helper program can't be loaded for a moment, many tools said that the visitor's file couldn't be converted. Now they say that a part of the tool couldn't be loaded, and to check the connection. Checked by breaking each download of Excel to PDF on purpose, one at a time. After that, the whole version for the live site passed again: 435 tests, 3 skipped on purpose.
- **From two other sessions:** browsers such as Firefox 121 are told that they're too old when a file is chosen, instead of showing blank pages, and a test of the editor waits for the redrawn page.

## Earlier: charts in Word, Excel and PowerPoint to PDF

On the public site, charts were missing from the PDFs of these three tools, and the result page said so. Now the browser draws them, and nothing is uploaded.

- **What's drawn:** columns, bars, lines, areas, pies, rings, radar, points, bubbles and stock charts, also stacked, as shares of 100, or several kinds in one chart. With titles, legends, labels, two scales, dates, groups of categories, error bars, trend lines with their formula, tables under the chart, and the colors, lines and fonts of the file. In Excel also charts on a sheet of their own and the small charts in cells.
- **What comes out:** real lines and real text, so a chart stays sharp when you zoom in and its words can be searched, also in Bangla.
- **What's left out:** surface charts, and the new kinds of Office 2016 such as maps and waterfalls when the file has no picture of them. The result says how many. 3-D charts are drawn flat.
- **Files created:** `frontend/lib/office-chart.ts`, `chart-math.ts` and `number-format.ts`, `frontend/tests/charts.spec.ts`.
- **Files changed, mainly:** `frontend/lib/excel.ts`, `word.ts`, `powerpoint.ts`, `word-shapes.ts`, `office-file.ts` and `page-reader.ts`, `frontend/lib/pdf/paint.ts` and `from-word.ts`, `frontend/lib/live-tools.ts`, `frontend/components/tools/browser-office-tool.tsx` and `frontend/bangla/`.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none.
- **Two older problems fixed on the way:** some Word files got an empty last page, and a color in a damaged theme wasn't checked before it went into the page that the browser lays out. That page can't run scripts, so nothing could happen, but now it's checked.
- **With our server, nothing changes.** There LibreOffice draws the charts.
- **Tested:** six new tests, at phone and computer sizes, one of which tries to smuggle scripts in. The whole version for the live site: 425 passed, 3 skipped on purpose. The version with our server: 393 passed, 47 skipped, because they are for the browser version or only for one screen size. After that, one small speed fix for charts in Excel cells was made, and all tests of these three tools passed again. The English and the Bangla page make the same PDFs.
- **Also checked, next to LibreOffice:** about 100 charts in eight files made for this, the same files saved again by LibreOffice, and charts with 32,000 points, which take two to six seconds. 40 files with random wrong numbers in their charts: none stops the tool or damages the PDF. 102 Word, Excel and PowerPoint files without charts give the same PDFs as before, except one that lost its empty last page.
- **Not exactly like Office:** see "Known limitations". **Not checked:** Microsoft Office itself, real files from offices, Safari, Firefox and a real phone.
- **On the live site since 28 December 2026.** There, all 166 addresses in the sitemap open, the sample charts come out the same as in the tests, and the tests for the browser version were run at phone and computer sizes: 424 passed, three were skipped on purpose, and one stopped because the browser tab crashed. That was a test of Compress PDF, which this work didn't change. Repeated 12 times on its own, it passed each time. The cause isn't known; the computer was running eight test browsers at once.

## Earlier: PowerPoint to PDF without a server

PowerPoint to PDF needed our server, so the public site showed it as "Soon". Now it works in the browser, and nothing is uploaded. It was the last finished tool that the public site didn't have.

- **What it takes:** up to 20 PPTX, PPTM or PPSX files at a time, 50 MB each. For an old PPT file, a locked or a damaged one, the page says what to do.
- **What comes out:** one PDF for each file, with a page for each slide in the size of the slides, real text in English and Bangla, links to websites and between slides, and a bookmark for each title. Several PDFs come as a ZIP.
- **What's kept:** designs from layouts and masters, backgrounds, pictures (also cropped, turned and see-through), about 180 kinds of shapes with their colors, gradients, lines and arrowheads, groups, SmartArt, tables, lists with signs and numbers, columns, turned text, formulas and slide numbers. Shapes stay sharp when you zoom in.
- **The result says what's different:** charts and pictures that were left out, hidden slides, fonts that were replaced, and old Bangla fonts such as SutonnyMJ.
- **With our server, nothing changes.** There the server still makes the PDF, because LibreOffice also reads PPT files and draws charts.
- **Files created:** `frontend/lib/powerpoint.ts`, `frontend/lib/office-outlines.ts`, `frontend/lib/pdf/from-powerpoint.ts`, `frontend/tests/powerpoint.spec.ts`.
- **Files changed, mainly:** `frontend/components/tools/browser-office-tool.tsx`, `frontend/lib/word-shapes.ts`, `office-file.ts`, `office-fonts.ts` and `page-reader.ts`, `frontend/lib/pdf/paint.ts` and `typeset.ts`, `frontend/lib/live-tools.ts` and `tools.ts`, `frontend/scripts/bangla.cjs` and `frontend/bangla/`.
- **Shapes in Word and Excel files are better too:** more kinds, and colors closer to Office.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none.
- **Tested:** five new tests for PowerPoint to PDF, at phone and computer sizes. One of them found that links in text couldn't be clicked, which is fixed. The whole version for the live site: 413 passed, 3 skipped on purpose. The version with our server: 391 passed, 37 skipped, because they are for the browser version or only for one screen size. The English and the Bangla page make the same PDFs.
- **Also checked, next to LibreOffice:** 30 presentations: 9 made for this with 180 shapes, tables, pictures and Bangla, 15 designs that come with LibreOffice, and 6 from our own PDF to PowerPoint. They were compared by eye. Most take about a second, and 100 crowded slides take 22 seconds. All 30 PDFs are clean in a strict checker (qpdf). 77 Word and Excel files were converted before and after this work, and no PDF changed.
- **Not exactly like PowerPoint:** see "Known limitations". **Not checked:** Microsoft PowerPoint itself, real presentations from offices, Safari, Firefox and a real phone.
- **On the live site since 28 December 2026.** There, all 166 addresses in the sitemap open, and all tests for the browser version pass on phone and computer sizes (413, and three skipped on purpose).

## Earlier: Excel to PDF without a server

Excel to PDF needed our server, so the public site showed it as "Soon". Now it works in the browser, and nothing is uploaded.

- **What it takes:** up to 20 XLSX or XLSM files at a time, 50 MB each. For an old XLS file, a locked or a damaged one, the page says what to do.
- **What comes out:** one PDF for each file, with the pages that Excel would print, real text in English and Bangla, working links, and a bookmark for each sheet. Several PDFs come as a ZIP.
- **One choice, for wide sheets:** keep the page setup in the file, or shrink the sheet so that all columns are on the page. If columns end up on pages of their own, the result says so.
- **What's kept:** numbers and dates in the format of the cell, also in Bangla digits, with lakh commas and with ৳; fonts, colors, lines, joined cells, turned, wrapped and centered text; table styles; colors and bars that follow the numbers; pictures, shapes and text boxes; print areas, page breaks, repeated rows and columns, headers, footers and page numbers. Hidden sheets, rows and columns stay hidden.
- **The result says what's different:** charts and pictures that were left out, formulas without a stored result, colors that follow a formula, fonts that were replaced, and old Bangla fonts such as SutonnyMJ.
- **With our server, nothing changes.** There the server still makes the PDF, because LibreOffice also reads XLS files and draws charts.
- **Files created:** `frontend/lib/excel.ts`, `excel-looks.ts`, `office-file.ts` and `office-fonts.ts`, `frontend/lib/pdf/from-excel.ts`, `frontend/tests/excel.spec.ts`.
- **Files changed, mainly:** `frontend/components/tools/word-tool.tsx`, which is `browser-office-tool.tsx` now and serves both tools, `office-to-pdf-tool.tsx`, `frontend/lib/word.ts` and `word-shapes.ts` (what both need moved out), `frontend/lib/pdf/paint.ts` and `frontend/lib/page-reader.ts` (turned text), `frontend/lib/live-tools.ts` and `tools.ts`, the homepage, the privacy page and `frontend/bangla/`.
- **New package:** `numfmt` (MIT), which writes numbers the way Excel's formats say. **Database changes:** none. **APIs created or changed:** none.
- **Tested:** seven new tests for Excel to PDF, at phone and computer sizes. The whole version for the live site: 403 passed, 3 skipped on purpose. The version with our server: 391 passed, 27 skipped, because they are for the browser version or only for one screen size; after that run only the Excel code for the browser and its notes changed.
- **Also checked, next to LibreOffice:** 115 Excel files that our own PDF to Excel tool made from open-source sample PDFs. All were converted, 108 with the same number of pages. The other 7 differ mostly because these files name no paper size: we use A4, LibreOffice uses US Letter. 21 samples made for this, with styles, Bangla, printing options and damaged parts, were compared by eye. Most files take one to two seconds, 20,000 rows take about ten. The English and the Bangla page make the same PDFs.
- **Not exactly like Excel:** see "Known limitations". **Not checked:** Microsoft Excel itself, real Excel files from offices, Safari, Firefox and a real phone.
- **On the live site since 28 December 2026.** There, all 164 addresses in the sitemap open, and all tests for the browser version pass on phone and computer sizes (403, and three skipped on purpose).

## Earlier still: Word to PDF without a server

Word to PDF needed our server, so the public site showed it as "Soon". Now it works in the browser, and nothing is uploaded.

- **What it takes:** up to 20 DOCX files at a time, 50 MB each. For an old DOC file, a locked or a damaged one, the page says what to do.
- **What comes out:** one PDF for each file, with real text in English and Bangla, working links, and bookmarks from the headings. Several PDFs come as a ZIP.
- **What's kept:** fonts of the same width for Calibri, Arial, Times New Roman and Courier New, paragraphs, lists, tables with merged cells and repeated headings, pictures, shapes, text boxes, watermarks, columns, tabs, headers and footers with page numbers, footnotes and endnotes, formulas, page borders, and pages of different sizes in one file.
- **The result says what's different:** fonts that were replaced, charts and pictures that couldn't be drawn, tracked changes, and old Bangla fonts such as SutonnyMJ.
- **With our server, nothing changes.** There the server still makes the PDF, because LibreOffice also reads DOC files and draws charts.
- **Files created:** `frontend/lib/word.ts`, `word-shapes.ts`, `word-math.ts` and `word-xml.ts`, `frontend/lib/pdf/from-word.ts` and `paint.ts`, `frontend/components/tools/word-tool.tsx`, `frontend/tests/word.spec.ts` and `office-files.ts`.
- **Files changed, mainly:** `frontend/lib/page-reader.ts`, `frontend/lib/pdf/from-html.ts` and `typeset.ts`, `frontend/lib/live-tools.ts`, `frontend/app/tools/[slug]/page.tsx`, `frontend/bangla/` and `frontend/tests/office.spec.ts`.
- **HTML to PDF changed a little too:** a heading always stays with the row after it, and a paragraph never leaves one row alone on a page.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none.
- **Tested:** the version for GitHub Pages passes 389 tests, and the one with our server 391, on phone and computer sizes. Three in each are skipped on purpose, and the ten for this tool only run without a server. The new ones check texts, headers, notes, lists, tables, links, tracked changes, columns, tabs, text boxes, several files at once, the messages, and a file full of addresses and scripts.
- **The Bangla page** makes exactly the same PDFs as the English one (6 files, 16 pages).
- **Also checked, next to LibreOffice:** 62 Word files, most of them from open-source projects or made for this. 58 have the same number of pages, among them a thesis of 108 pages. The other four: 1 page instead of 2 (twice), 2 instead of 1, and 422 instead of 424. In the thesis and the 422 pages, every word is the same. Those 422 pages took 20 seconds, and most files take 1 or 2.
- **Not exactly like Word:** see "Known limitations". **Not checked:** Microsoft Word itself, Safari, Firefox and a real phone.
- **On the live site since 28 December 2026.** There, all 162 addresses in the sitemap open, and the tests for this tool, HTML to PDF, the Bangla pages and the site's pages passed on phone and computer sizes (71, and one skipped on purpose).

## Earlier: HTML to PDF without a server

This tool was planned for the server. But a browser already knows how to lay out a web page, so it now does that on the visitor's own device, and nothing is uploaded.

- **What it takes:** an HTML file, HTML that's pasted, or a page saved from Chrome or Edge as "Webpage, Single File", which has its pictures and styles inside.
- **What comes out:** a PDF with real text in English and Bangla, working links, and bookmarks from the headings. Tables that go on over several pages repeat their heading. Rows of text, pictures and small boxes aren't cut in two. What's too wide for the paper gets smaller, down to half.
- **Choices:** A4 or US Letter, upright or sideways, and four sizes of margins.
- **Safe with pages from strangers:** programs in the page never run, and nothing is loaded from other websites. When pictures or styles are missing for that reason, the result says so.
- **A web address can't be typed in.** Browsers don't let one site read another. That would need our server.
- **Also done:** Bangla numbers from Page Numbers are real text now, so they can be searched and copied. On 600 pages that takes 0.9 seconds instead of 7.9. A page that doesn't exist says so in both languages.
- **Files created:** `frontend/lib/page-reader.ts`, `frontend/lib/web-page.ts`, `frontend/lib/pdf/from-html.ts`, `frontend/components/tools/html-tool.tsx`.
- **Files changed, mainly:** `frontend/lib/type.ts`, `frontend/lib/pdf/typeset.ts` and `stamp.ts`, `frontend/lib/live-tools.ts`, `frontend/lib/limits.ts`, `frontend/app/tools/[slug]/page.tsx`, `frontend/app/not-found.tsx`, `frontend/bangla/`, `frontend/scripts/bangla.cjs`, and the tests.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none.
- **Tested:** the version with our server passes 391 tests, and the one for GitHub Pages 379, on phone and computer sizes. Three in each are skipped on purpose. After that, one change made very long pages faster, and the 44 tests around this tool ran again on the version with our server. New tests check the text, links, bookmarks and page breaks, 23 ways in which a page could reach another server, saved pages with styles and pictures, and that the English and the Bangla site make the same PDF.
- **Also checked:** eight pages were looked at next to Chrome's own print, two of them from our site, and four more on their own: Node.js documentation, PyPI, another PDF site and a very long page. A strict checker found no problems in the PDFs. A page of 1 MB became 284 pages in 7.5 seconds, and one of 4.8 MB 1,004 pages in 23.
- **Not exactly like the page:** see "Known limitations". **Not checked:** Safari, Firefox and a real phone.
- **On the live site since 28 December 2026.** There, all 160 addresses in the sitemap open, and the tests for this tool, page numbers, the Bangla pages, merging and the site's pages passed on phone and computer sizes (76, and two skipped on purpose).

## Earlier: the whole site in Bangla

Every page and every tool now exists in Bangla too, below `/bn`. The globe at the top switches between the languages and stays on the same page.

- **What's in Bangla:** all 2,161 texts, from the menu to error messages and the messages of our server. Numbers, dates, page ranges and file sizes use Bangla digits. Number fields take both kinds.
- **For Bangla visitors, some choices start differently:** page numbers, headers and footers in Bangla digits, and the stamp "অনুমোদিত". English can still be chosen.
- **Search** finds tools by their Bangla and their English names.
- **Search engines** find both versions in the sitemap, each with a pointer to the other.
- **Nothing gets slower.** The Bangla texts are put in while the site is built, not in the visitor's browser. The site grows by 21 MB on the server, and the build takes about 15 seconds longer.
- **Still in English on purpose:** names such as PDF, Word and JPG, the brand, the plan names, and the names of downloaded files, such as `report-merged.pdf`.
- **Also fixed:** the editor's buttons could run into each other on phones when their names were long.
- **Files created:** `frontend/bangla/` (the texts), `frontend/scripts/bangla.cjs` and `build.mjs` (which replaces `write-headers.mjs`), `frontend/lib/bangla.ts`, `frontend/components/language-links.tsx`, `frontend/tests/bangla.spec.ts`.
- **Files changed, mainly:** `frontend/next.config.ts`, `frontend/lib/site.ts`, `format.ts` and `pages.ts`, `frontend/components/header.tsx`, `frontend/app/sitemap.ts`, and the tools that show numbers or dates.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none.
- **Tested:** the version with our server passes 381 tests, and the one for GitHub Pages 369, on phone and computer sizes. Three in each are skipped on purpose. New ones check that no text lacks its Bangla, that the menu leads to the same page, and that files come out right.
- **Also checked:** every button of all 66 browser tools on the Bangla site, and the width of all 95 Bangla pages on a phone. The English tests also ran on a copy where each translated text was marked. That showed one translated text inside a file, "Page 5 of 7", which stays English now when English numbers are chosen.
- **Not checked:** the wording, by someone who speaks Bangla. No real phone, and neither Safari nor Firefox.
- **On the live site since 28 December 2026.** There, all 158 addresses in the sitemap open, and the tests for the Bangla pages, starting up, merging and the site's pages passed on phone and computer sizes (60, and two skipped on purpose).

## Earlier: buttons that always answer, and every tool on the homepage

Buttons didn't work all the time. So every button on the 66 tools that work in the browser was pressed. In an up-to-date browser with a good connection they answered, so the causes were around them:

| What went wrong | Now |
|---|---|
| **In browsers from before 2026 no tool could show a PDF,** and there was no message. PDF.js needs a very new browser unless its other build is used | Works in browsers from early 2024 on. Older ones get a message |
| **A press while the page was still loading was lost.** On a slow phone that takes one to three seconds | It's kept and done when the page is ready. Files can be chosen at once |
| **One lost script made every button on the page useless** (9 of the 10 scripts) | The page loads itself again, and if that doesn't help, it says what's wrong |
| **After a new version was published, pages that were still open** said that the device had run out of memory | They ask for a reload |
| **A press on a tool showed nothing for up to three seconds** on a slow phone | A turning circle shows at once |
| **Short messages, such as "1 file skipped", lay on the main button** for six seconds, and on the zoom buttons of the editors | They show at the top of tool pages, and above the zoom buttons in editors |
| **Gray buttons without a reason** in Split PDF and the page tools, and "Move earlier" on a page that was already first | The reason is next to the button, and the button is off when there's nothing to move |

- **The homepage starts with all 79 tools,** by category, with the search above them. The large drop box for merging, "Popular tools" and the list of one category at a time are gone, because the full list replaces them.
- **Deleted:** the page `/design-system`, which was public but only showed sample buttons, the homepage's drop box, and settings that nothing else used. A search for unused files, packages and code found nothing else, apart from the server's versions of seven tools that now run in the browser. They stay for the planned API and Premium.
- **Texts put right:** the homepage said that a scan has to go through OCR PDF before PDF to Word, and Premium promised scans to Word and Excel, which are free now.
- **Files created:** `frontend/components/start-up.tsx`, `frontend/components/ui/opening.tsx`, `frontend/tests/start-up.spec.ts`. **Files deleted:** `frontend/app/design-system/`, `frontend/components/hero-dropzone.tsx`.
- **Files changed, mainly:** `frontend/app/page.tsx`, `frontend/components/tool-directory.tsx`, `frontend/components/ui/dropzone.tsx` and `tool-card.tsx`, `frontend/lib/pdf/error.ts`, `frontend/next.config.ts`, and the tests.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none.
- **Tested:** 368 browser tests passed on phone and computer sizes, and 356 on the version for GitHub Pages, below its address. In each, two were skipped on purpose, as before. The new ones cover a press and a file before the page is ready, lost code, a missing part and older browsers. A script pressed every button that shows after choosing a file, on all 66 tools that work in the browser, and all answered. An open page also kept working when the site was replaced under it. The older browsers were imitated by taking away what they lack, so no real old browser was tried. The server's program didn't change, so its own tests weren't run again.
- **On the live site since 28 December 2026.** There, all 79 addresses in the sitemap open, and the tests for starting up, merging and the site's pages passed on phone and computer sizes (47, and one skipped on purpose). Pages were also drawn correctly in an imitated browser from early 2024.

## Earlier: Scanned PDF to Word and Scanned PDF to Excel without a server

Both needed our server, so the public site showed them as "Soon". Now they work in the browser, and the scan isn't uploaded. Only three tools are left that need a server: Word, Excel and PowerPoint to PDF.

- **The same program as on our server,** with Tesseract running right beside it. The first time, it fetches about 21 MB. After that, a page takes about five seconds on a computer.
- **The limit** rose from 50 pages and 100 MB to 200 pages and 200 MB at a time.
- **Pages can lie any way.** The browser tries each way until the words make sense.
- **Different from before:** no comparison of the new file with the scan, because only LibreOffice on a server can draw a Word file. The page asks people to check names, numbers and dates against the scan.
- **PDF to Word and PDF to Excel** now send people with a scan to these two tools, instead of to OCR PDF first.
- **Also fixed, in OCR PDF, Bangla OCR and Image to Text:** a page with narrow columns of numbers could be read lying on its side, so its words came out in the wrong order.
- **Also fixed, in all of these:** pages with only a few short lines could lose some of them, because of a setting inside the Bangla language data. Such pages are now read a second time without it.
- **Also fixed, in both scan tools:** a first or last digit could come twice, such as "১ ১৫,৫০০" for ১৫,৫০০.
- **Files created:** `backend/app/tess.py` (taken out of `ocr.py`), `frontend/assets/eng-fast.traineddata.gz` (English language data from Ubuntu, Apache-2.0).
- **Files changed, mainly:** `backend/app/scan.py`, `from_scan.py`, `ocr.py` and `in_browser.py`, `frontend/scripts/python-worker.js` and `copy-assets.mjs`, `frontend/lib/pdf/to-office.ts` and `read-scan.ts`, `frontend/components/tools/scan-to-office-tool.tsx` and `scan-form.tsx`, `frontend/lib/live-tools.ts`, the privacy page, and the tests.
- **New packages:** none. **Database changes:** none. **APIs created or changed:** none. `POST /v1/jobs/scan-to-word` and `scan-to-excel` still work, but the site doesn't use them anymore.
- **Tested:** 356 browser tests passed on phone and computer sizes, and 344 on the version for GitHub Pages, below its address. In each, two were skipped on purpose, as before. The server's own 118 tests passed too. OCR PDF was compared with the live version on the same 74 scans: 18,310 words right instead of 18,308, and just as fast. No automatic test covers the second reading, because only noisy scans need it, not the simple pictures that our tests draw. Nothing was opened in Microsoft Office, and nothing was tried on a real phone, or in Safari or Firefox.
- **Live since 27 December 2026.** On the live site, all 36 browser tests of the two tools, OCR and PDF to Office passed, and all 79 pages in its sitemap open. The first scan took 10 seconds to become a Word file there, with a download of 20 MB. The next one, to Excel, took 9 seconds and downloaded almost nothing.

| Checked | Result |
|---|---|
| Scanned PDF to Word, 74 PDFs from open-source projects made to look scanned, compared with our server's program | 63 files made, the server 62. The others have no words that Tesseract can read, such as pages of drawings or Chinese. Words that are right: 18,829 of 23,012, on the server 18,823. Numbers: 3,597 of 4,257, on the server 3,606 |
| Numbers in Bangla tables, 132 in each of six fonts, in Excel | 61 of 792 wrong. Our server's program: 97. Half of the wrong ones are in one font, Ani |
| Seven scans of our own (Bangla notice, exam results, form and newspaper page, English invoice, letter and bank statement) | Looked at by eye: all tables, logos, signatures and photos are in place. All amounts in the invoice and the bank statement are right. In the form, one Bangla grade became an English number. In the bank statement, two codes got a letter O for a zero (SALO226) |
| A scan of 200 pages, 88 MB | Worked. 17 minutes on our cloud machine, and at most 1.1 GB of memory. That's a lot for a phone, so the page says that a computer is much faster |
| The first download | 21 MB |

## Earlier: PDF to Excel and PDF to PowerPoint without a server

Both needed our server, so the public site showed them as "Soon". Now they work in the browser, and the file isn't uploaded.

- **One converter for three tools.** PDF to Word, Excel and PowerPoint share one program in the browser, the same one as on our server. It's fetched once, about 15 MB, and then serves all three.
- **PDF to Excel** keeps its choices: only the tables or all the text, on one sheet or a sheet for each page. **PDF to PowerPoint** makes a slide of each page.
- **The limit** rose from 100 MB for each file to 200 MB for all files together. It's still 200 pages at a time.
- **Different from before:** no preview of the new file, because only LibreOffice on a server can draw one. The page asks people to look through the result.
- **Files created:** none. Renamed: `frontend/lib/pdf/to-word.ts` to `to-office.ts`, and `frontend/scripts/word-worker.js` to `python-worker.js`.
- **Files changed, mainly:** `backend/app/pages.py`, `from_pdf.py` and `in_browser.py`, `frontend/components/tools/pdf-to-office-tool.tsx`, `frontend/lib/office.ts` and `live-tools.ts`, `frontend/scripts/copy-assets.mjs`, the home and privacy pages, and the tests.
- **New packages in the browser:** openpyxl, et_xmlfile and python-pptx (MIT), and XlsxWriter (BSD-2-Clause). They're fetched from PyPI when the site is built, and refused if their fingerprint is wrong.
- **Database changes:** none. **APIs created or changed:** none. `POST /v1/jobs/pdf-to-excel` and `pdf-to-powerpoint` still work, but the site doesn't use them anymore.
- **Tested:** 358 browser tests passed on phone and computer sizes, and 338 on the version for GitHub Pages, below its address. In each, two were skipped on purpose, as before. The server's own 116 tests passed too. The container for the site wasn't built again. Nothing was opened in Microsoft Excel or PowerPoint.
- **Live since 27 December 2026.** On the live site, all 18 browser tests of the three converters passed, and all 77 pages in its sitemap open. The first PDF took 10 seconds there, with a download of 15 MB. The next two tools downloaded nothing more.

| Checked | Result |
|---|---|
| PDF to Excel, 75 PDFs from open-source projects, compared with our server's program | The same files in all cases: 39 with only the tables, and 68 with all the text. 29 PDFs have no table, and the tool says so |
| PDF to PowerPoint, the same 75, compared in the same way | 68 made, with every word the same. In 7 of them small spacing differs |
| The other 7 of the 75 | Six are scans or empty, and one lacks its Chinese font. Both tools refuse them and say why |
| Open the 68 presentations and the 68 Excel files with all the text in LibreOffice | All open, and each presentation has as many slides as the PDF has pages |
| PDF to Word, before and after this change | The same 68 files |
| 200 dense pages with charts | Excel 69 s, PowerPoint 103 s |

## Earlier: Compress PDF and PDF to Word without a server

Both needed our server, so the public site showed them as "Soon". Now they work in the browser, and the file isn't uploaded.

- **Compress PDF:** the same choices as before: Light, Balanced, Strong, your own settings, or a size you need. It also shrinks pictures made for a printing press (CMYK) now, and packs text tighter. The limit rose from 100 to 200 MB, and there's no limit on pages.
- **PDF to Word:** runs the same program as our server, in Python inside the browser. The first time, it fetches about 15 MB. A page takes a second or less.
- **Different from before, in PDF to Word:** no preview of the new file, because only LibreOffice on a server can draw one. The page asks people to look through the result.
- **It stops when words would go missing.** Some PDFs name a Chinese, Japanese or Korean font but don't hold it. In a browser, the PDF engine then leaves letters out. The tool notices this and says so.
- **Files created:** `frontend/lib/pdf/compress.ts`, `frontend/lib/pdf/to-word.ts`, `frontend/scripts/word-worker.js`, `backend/app/pages.py` (taken out of `from_pdf.py`), `backend/app/in_browser.py`.
- **Files changed, mainly:** `frontend/lib/jpeg.ts` (was `gray-jpeg.ts`), `frontend/lib/pdf/web.ts`, `frontend/scripts/copy-assets.mjs` and `qpdf-worker.js`, `frontend/lib/live-tools.ts`, `frontend/lib/office.ts`, `frontend/components/tools/compress-tool.tsx` and `pdf-to-office-tool.tsx`, the home and privacy pages, `frontend/Dockerfile`, `compose.yaml`, `backend/app/from_pdf.py` and `worker.py`. `frontend/lib/compress.ts` is gone.
- **New package:** `pyodide`. Building the site also fetches five Python packages from PyPI and jsDelivr, and refuses them if their fingerprint is wrong. All free for commercial use.
- **Database changes:** none. **APIs created or changed:** none. `POST /v1/jobs/compress-pdf` and `pdf-to-word` still work, but the site doesn't use them anymore.
- **Tested:** 360 browser tests passed on phone and computer sizes, and 334 on the version for GitHub Pages, below its address. In each, two were skipped on purpose, as before. Three of these ran out of time in the full run, where eight tests share one machine, and passed after they got smaller pictures or more time. The server's own 116 tests passed too. The container for the site wasn't built again, only its files and settings were checked.
- **Live since 27 December 2026.** On the live site, all 28 browser tests of the two tools passed, and all 75 pages in its sitemap open. The first PDF took 11 seconds to become a Word file there, with a download of 14 MB.

| Checked | Result |
|---|---|
| Compress, Balanced, 75 PDFs from open-source projects | 57% smaller in total. The server made them 58% smaller. That was before the browser could shrink pictures in printer inks |
| Compress, Strong, the same 75 | 66 got smaller, from 30.6 to 10.0 MB. For the other 9 the tool says that it can't. The slowest took 4.5 s |
| What the 66 still hold | The same pages, text, links, bookmarks, form fields, titles and attached files. Drawn by Chrome's PDF engine, no part of a page changed color much |
| Compress a scanned book of 168 MB and 60 pages | 28 MB in 14 s |
| PDF to Word, the same 75, compared with our server's program | In 68 files every word is the same, and only small spacing and the way pictures are stored differ. Six are scans or empty, and one lacks its Chinese font. The tool refuses these seven and says why |
| Open those 68 in LibreOffice | All open. 67 have as many pages as the PDF, one has a page more |
| PDF to Word, 200 dense pages with charts | 110 s, with 1.4 GB of memory at most |
| PDF to Word, a scanned book of 60 pages | Refused after 5 s, with the advice to use OCR PDF first |

## Earlier: 19 more tools without a server

- **Sign and check:** Sign PDF (drawn, typed or a picture, with initials and date), Flatten PDF, Extract Images, Extract Links, Detect Page Orientation, Font Inspector, Accessibility Checker.
- **Get content out:** PDF to Markdown, HTML, EPUB, JSON and CSV, and Extract Tables to Excel or CSV.
- **Make, compare and repair:** Text to PDF, Markdown to PDF, Compare Documents, Repair PDF, Optimize for Web, Validate Signatures.
- **Better in the editor and in forms:** a row with an emoji or a letter that our fonts don't have used to become one picture. Now only that letter does, and the words around it can be searched.
- **Compare Documents** moved from AI PDF Tools to Document Tools, because it uses no AI. Its address is the same.
- **Files created, mainly:** in `frontend/lib/pdf/`: `structure.ts`, `tables.ts`, `write-out.ts`, `write-excel.ts`, `signatures.ts`, `repair.ts`, `web.ts`, `compare.ts`, `compose.ts`, `accessibility.ts`, `find-links.ts`, `pictures.ts`; also `frontend/lib/diff.ts`, `frontend/scripts/qpdf-worker.js`, and in `frontend/components/tools/`: `check-tools.tsx`, `extract-tools.tsx`, `flatten-tool.tsx`, `structure-tools.tsx`, `repair-tools.tsx`, `signatures-tool.tsx`, `compare-tool.tsx`, `compose-tool.tsx`. Tests: `structure-tools`, `file-tools`, `compare`, `compose` and others.
- **Files changed, mainly:** `frontend/lib/pdf/typeset.ts`, `read-page.ts`, `to-text.ts`, `frontend/lib/live-tools.ts`, `frontend/lib/tools.ts`, `frontend/app/tools/[slug]/page.tsx`, `frontend/scripts/copy-assets.mjs`.
- **New packages:** `@neslinesli93/qpdf-wasm`, `pkijs`, `asn1js`, `marked`. Free for commercial use.
- **Tested:** 352 browser tests passed on phone and computer sizes, and 306 on the version for GitHub Pages, below its address. In each, two were skipped on purpose, as before.
- **Live since 27 December 2026,** with the five tools below. On the live site, 86 browser tests of the new tools passed and all 92 pages open.
- **Database changes:** none. **APIs created or changed:** none.

### What's left

| Tool | What it needs |
|---|---|
| Chat with PDF, Summarize, Translate, Extract Data, Question Generator, Explain | An AI provider, which costs money for each use, and a server that keeps its key secret |
| Request Signatures | Accounts, email and a server |
| PDF to PDF/A, Validate PDF/A | More programs on our server |

## Earlier: five more tools without a server

- **Change Page Size:** A4, A3, A5, Letter, Legal or your own size in millimeters, for all pages or some. What's on the page grows or shrinks to fit, or keeps its size, which adds margins. Links, comments, form fields and bookmarks move along.
- **Grayscale PDF:** text, drawings and pictures become gray. Text stays text. The result can be compared with the original, and pages that still have color are named.
- **OCR PDF, Bangla OCR and Image to Text now read on the visitor's device.** They needed our server before. The file isn't uploaded, it costs us nothing, and it makes fewer mistakes: in 100 letters, 0.7 wrong in Bangla (1.1 on the server) and 2.1 in Bangla with English (4.4). The limit rose from 50 to 200 pages.
- **The first time, the browser fetches 5.8 MB** to read with. A full page takes a few seconds, up to 11 when it's packed with small text. That was 3 on the server.
- **Files created:** `frontend/lib/pdf/page-size.ts`, `grayscale.ts` and `read-scan.ts`, `frontend/lib/gray-jpeg.ts`, `frontend/lib/scan-picture.ts`, `frontend/components/tools/page-size-tool.tsx` and `grayscale-tool.tsx`.
- **Files changed, mainly:** `frontend/lib/pdf/content.ts` (reads every drawing command, not only text), `read-page.ts`, `preview.ts`, `live-tools.ts`, `scan-form.tsx`, `ocr-tool.tsx`, `scripts/copy-assets.mjs`, and the privacy page. `frontend/lib/ocr.ts` is gone.
- **New packages:** `tesseract.js` and its data for Bangla and English. Free for commercial use.
- **Database changes:** none. **APIs created or changed:** none. `POST /v1/jobs/ocr-pdf` still works, but the site doesn't use it anymore.

## Going live: the setups are ready

[GO_LIVE.md](GO_LIVE.md) explains all three.

### Free, on GitHub Pages

- **Live since 27 December 2026,** with the browser tools, at https://redwan20617.github.io/PDF-Making/. GitHub builds and publishes the site after each change to `main`.
- **For showing and trying only.** GitHub doesn't allow online businesses there.
- **Tested** below that address, on phone and computer sizes, with a stand-in for GitHub Pages: 232 browser tests passed. On the first live version, 85 browser tests passed and every link worked.
- **Files created:** `.github/workflows/pages.yml`. **Database and API changes:** none.

### Free, on Cloudflare

- **The browser tools, without uploads.** The other 9 stay marked "Soon". The rented server can follow later.
- **Tested** in Cloudflare's own test program, on phone and computer sizes: 208 browser tests passed. That was before the five newest tools. The full version with our server still passes all of its tests.
- **Files created:** `frontend/wrangler.jsonc`, `frontend/scripts/write-headers.mjs`. **Database and API changes:** none.
- **Still needed:** a Cloudflare account. It hasn't run on a real one yet. Cloudflare publishes the branch `main`, so work goes there only when it's finished.

### On a rented server

- **One rented server runs everything.** It installs itself from one text that's pasted while ordering it (`server-setup.sh`). [GO_LIVE.md](GO_LIVE.md) explains each step.
- **HTTPS** arrives and renews by itself. `www` leads to the main address.
- **Closed a gap:** the program that opens visitors' files couldn't reach the internet, but it could reach the machine it runs on. Now it can't.
- **Closed another:** the site's own port was open to everyone, which let a visitor invent an address and avoid the limits.
- **Once a month** the server builds itself again with the latest security fixes.
- **Tested** in the real containers, over HTTPS: 26 browser tests, invented addresses, and attempts to get out of the server. The setup text was tried with stand-ins for the parts that need a real server. It hasn't run on a rented server yet.
- **Files created:** `server-setup.sh`, `docs/GO_LIVE.md`. **Database and API changes:** none.
- **Still needed:** a domain name, a server, a contact address, and a privacy policy and terms that a lawyer has read.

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
- **Design system:** all 20 component types from the brief. They're in `frontend/components/ui/`.
- **Pages:** homepage (11 sections), tool directory with search and category filter, 10 category pages, 79 tool pages, pricing, privacy, developers, log in, 404 and error pages.
- **Merge PDF:** first real tool, and the pattern for the rest. Previews, drag or arrow-button ordering, limits, real progress, cancel, output check, download.
- **Search basics:** per-page titles, descriptions and canonical links, sitemap, robots.txt, structured data on live tools. Unfinished tool pages are kept out of search engines.
- **Database changes:** none. **APIs created:** none.

## Phase 2, part 1: page and image tools

- **Split PDF:** by page ranges, number of pages, or file size. Previews show which file each page goes to. Downloads one by one or as a ZIP.
- **Extract and Remove Pages:** click pages or type `1-3, 5`. Bangla digits work.
- **Organize, Reorder, Rotate, Duplicate, Insert Blank, Reverse:** one page grid with drag and drop by mouse or touch, buttons for keyboards, and undo.
- **JPG and PNG to PDF:** A4, Letter or the image's own size, with margins. Photos taken sideways come out upright.
- **PDF to JPG and PNG:** chosen pages at 96, 150 or 300 dpi.
- **Fixed in Merge PDF:** links between pages used to point at hidden copies of those pages. They now go to the right page, and nothing is stored twice.
- **Database changes:** none. **APIs created or changed:** none.

## Phase 2, part 2: watermark, page numbers, passwords and metadata

- **Watermark PDF:** text in any language or a logo, seven positions or repeated across the page, size, color, direction and strength.
- **Add Page Numbers:** English or Bangla, four styles, six positions, any first number, any pages (so a cover can be skipped).
- Both show a live preview made by the tool itself, so it can't differ from the download. Marks sit upright on turned and cropped pages. Bookmarks and form fields survive.
- **Protect PDF:** AES-256, the strongest encryption in the PDF standard. The tool checks that the new file can't be opened without the password.
- **Unlock PDF:** needs the password. For files that only have restrictions, it needed the owner's password until 28 December 2026. Now it needs none. It doesn't guess or break passwords.
- **Metadata Viewer and Inspect Permissions:** details, dates, apps, XMP, page sizes, attachments, scripts, signatures, photos with camera details, encryption and what the owner allows.
- **Remove Metadata:** clears all of those details, on every page and inside JPG photos, and deletes unused leftovers from the file.
- **JPG to PDF** no longer passes on where and when a photo was taken.
- **Fixed in the PDF library:** unlocking lost the title and left many files marked as locked, and a bracket in a title could damage the file. See TECHNICAL_ARCHITECTURE.md.
- **Database changes:** none. **APIs created or changed:** none.

## Phase 2, part 3: page-level merging

- **Merge PDF** takes JPG and PNG images as well as PDFs. **Arrange pages** shows every page of every file, to mix, rotate, copy, delete or add blanks before merging.
- **Add Pages from Another PDF:** new. The pages go after the selected page.
- Both use the same page grid as Organize Pages, now in `components/tools/page-editor.tsx`. Links keep working between pages of one file, even when another file's pages sit between them.
- **Database changes:** none. **APIs created or changed:** none.

## Phase 2, part 4: Compress PDF and the first server

- **Compress PDF:** Light, Balanced, Strong, your own settings, or a size you need. Shows both sizes, the percentage saved, and every page before and after, with a border to drag and a zoom.
- It says so when a file can't get smaller, or can't reach the size asked for and stay readable. It never hands back a file that isn't smaller.
- Only pictures are compressed. Text, links, bookmarks and forms stay as they are. If the colors of a page would change, its pictures are left alone.
- **The server** (`backend/`): Python and FastAPI. It checks each upload, handles a few files at a time, each in its own limited program, and deletes both files after use. See `backend/README.md`.
- **Containers:** `docker compose up --build` starts the whole site, with the server cut off from the internet.
- **Without a server,** the site still works, and Compress PDF is marked "Soon". (Since 27 December 2026 it needs no server.)
- **Database changes:** none. **APIs created:** the first four addresses, in API_DOCUMENTATION.md.

## Phase 3, part 1: Word, Excel and PowerPoint to PDF

- **Three new tools:** DOCX, DOC, XLSX, XLS, PPTX and PPT. Up to 20 files at once, 100 MB each. Several PDFs come as a ZIP. If one file fails, the others still arrive and the page says why it failed.
- Text, tables, pictures, charts and links are kept, and Word headings become bookmarks. Bangla in Unicode comes out right.
- **Wide Excel sheets:** keep the page setup in the file, or shrink each sheet so all its columns fit.
- **Honest about fonts:** the result names each font we don't have. For old Bijoy fonts such as SutonnyMJ, it warns that the letters will be wrong.
- **The server is safer, for Compress PDF too:** the program that opens a file can now read nothing but that file. This closes most of the risk noted in Phase 2.
- **Containers:** the server's container is now built on Ubuntu 24.04 with LibreOffice and fonts, and is 1.2 GB.
- **Database changes:** none. **APIs created:** three addresses. **Changed:** none; the existing ones work as before.

## Phase 3, part 2: PDF to Word, Excel and PowerPoint

- **Three new tools,** for up to 20 PDFs at once and 200 pages at a time. For a single PDF you can pick pages.
- **PDF to Word:** real paragraphs, headings, lists, columns, tables, links, pictures, headers, footers and page numbers that count by themselves (also i, ii, iii).
- **PDF to Excel:** tables with and without lines. Amounts, percentages and dates become real values, also in Bangla digits and with lakh commas. Phone and account numbers stay as written. Tables only, or all text too; one sheet, or one for each page.
- **PDF to PowerPoint:** each page becomes a slide with text, tables and pictures you can move and change.
- **Before you download,** you see the new file next to your PDF, page by page.
- **Honest about what it can't do:** it stops when a PDF holds only wrong letters or no text. It names pages that became pictures, scans with stored text, replaced fonts, old Bijoy fonts, and extra pages.
- The engine is our own, because the ready-made ones have licences that don't fit or did much worse. See TECHNICAL_ARCHITECTURE.md.
- **Database changes:** none. **APIs created:** `POST /v1/jobs/pdf-to-{word,excel,powerpoint}` and `GET /v1/jobs/{id}/preview`. **Changed:** none; the existing ones work as before.

## Phase 3, part 3: PDF Editor and Annotate PDF

- **PDF Editor:** a full-window workspace with page thumbnails, zoom, search, undo and redo. Add text, JPG and PNG images, shapes, drawings, highlights and notes. Move, resize, restyle, copy and delete them.
- **Change words and pictures that are already in the PDF.** This is its own mode, "Edit PDF", apart from adding things on top. Changed words keep their font, size, color and place, and nothing else on the page moves. The old words are taken out of the page, not covered.
- **Honest about what can't be changed:** scans, old Bijoy fonts and files that hold wrong letters are refused with a reason. If the PDF's font lacks a letter, the line switches to a similar font and the editor says so.
- **Bangla:** new text has the right conjuncts, brings its own font along, and can be searched and copied.
- **Annotate PDF:** highlight, underline, strike out, draw, shapes, arrows, notes, and a comment on any of them. They're saved as standard PDF comments, and the page's own contents stay untouched.
- **Pages:** move, turn, delete, or add a blank one. What's on a page goes with it.
- **On a phone:** tools at the bottom, one finger to scroll or draw, two to zoom. The back button asks before changes are lost.
- Both run fully in the browser and are free.
- **Database changes:** none. **APIs created or changed:** none.

## Phase 3, part 4: fillable forms

- **Fill PDF Form:** type right on the page, or in a list beside it that also suits phones and screen readers. Text, one letter per box, checkboxes, choices, dropdowns, lists and dates with a calendar. It asks before saving if a required field is empty.
- **Two ways to save:** keep the form fillable, or lock the answers so that they become part of the page.
- **Create Fillable PDF:** add text, checkbox, choice, dropdown, date and signature fields by a tap or a drag. A field takes its name from the words beside it. Required, letter limit, one box per letter, letter size, alignment, border, date format and help text can be set. Fields that are already in a PDF can be moved, renamed, changed and deleted.
- **Detect Form Fields:** finds lines, dots, boxes, table cells, checkboxes and circles, in scans too, and puts the right kind of field on each. Everything it finds can be checked and changed before saving.
- **Templates:** keep a set of fields in the browser and use it on another PDF. It stretches to the size of the page.
- **Bangla** works in answers, names, choices and help text, and is written as real text with the right conjuncts.
- **Signature fields** are empty places for a signature, for apps that can sign. Signing itself comes in Phase 8.
- All three run fully in the browser and are free.
- **Also fixed:** tapping once to place a shape in the PDF Editor didn't leave it selected.
- **Database changes:** none. **APIs created or changed:** none.

## Phase 3, part 5: page tools

- **Header & Footer:** text at the left, center and right of the top and bottom. The page number, number of pages, date and file name fill themselves in, in English or Bangla digits. Long text goes on in a new row instead of leaving the page.
- **Stamp PDF:** eight ready stamps in English and in Bangla, or your own words, with a second row for a name or date. Point at the preview to place it.
- **Crop PDF:** drag a frame, type millimeters, or let the tool find the empty margins. The same margins go from every chosen page.
- **Links & Bookmarks:** drag a box and say where it leads: a web address, an email address or a page. Links and bookmarks that are already in the PDF can be changed, moved and deleted. Bookmarks have levels, and a new one suggests the largest words on the page as its name.
- **Attach Files, Attachment Viewer and Remove Attachments:** any kind of file, also files pinned to a page with a paperclip. The viewer opens locked PDFs with their password.
- Headers, footers and stamps are real text, Bangla included, so they can be searched and copied.
- All seven run fully in the browser and are free.
- **Also fixed:** merging and splitting drop the files attached to a PDF, but didn't say so. Now they warn first, as they do for bookmarks and form fields.
- **Database changes:** none. **APIs created or changed:** none.

## Phase 3, part 6: Redact PDF

- **Cover** words by dragging over them, or any area: a picture, a signature, a stamp. Boxes can be moved, resized, deleted and undone before anything is saved.
- **Find words** covers a name or number everywhere at once. It also looks in form fields, comments, their authors and link addresses.
- **Before saving, the tool looks again.** It says where covered words also stand elsewhere, and covers them on request. It names the pages that search can't read: scans, and old Bangla fonts such as SutonnyMJ.
- **What's covered is deleted, not hidden.** Each covered page is built again from a picture of what can be seen, with the boxes already in it. Nothing else of the old page goes into the new file. Bookmarks, fillable fields, attached files, document details and scripts are left out too.
- Pages without a box keep their text, links and quality. Answers in form fields there stay, as plain text.
- It runs fully in the browser and is free.
- **Also fixed:** layers that were hidden in a PDF became visible when its pages were merged, split or extracted. Now they stay hidden.
- **Also fixed:** after merging, splitting or taking out pages, answers typed into a form were invisible in Chrome, although our own preview showed them. Now they become part of the page, and the warning says so.
- **Database changes:** none. **APIs created or changed:** none.

## Phase 4, part 1: OCR PDF, Bangla OCR and Image to Text

- **Reads printed Bangla and English** from scanned PDFs, photos and screenshots. Several photos become one PDF.
- **OCR PDF and Bangla OCR** give back the same pages with invisible words over them, so they can be searched and copied. The pages look exactly as before. The text can also be copied or downloaded as a file.
- **Image to Text** gives the text only.
- **Copes with real pages:** crooked, sideways, upside down, in a shadow, on gray paper, in columns. Lines are joined into paragraphs, so the text can be pasted into Word.
- **Shows each page next to its text,** and says which pages were hard to read, had no words, or had text already.
- **Old Bangla fonts:** a PDF in SutonnyMJ or a similar font is read by how it looks, so its text comes out as Unicode.
- Scans that hold text from an earlier reading can be read again. The old words are replaced.
- 50 pages at a time. A full page takes about three seconds. (Now 200 pages, on the visitor's device. See the top of this page.)
- **Also fixed:** two editor tests sometimes failed on a busy machine, because the page was still scrolling when they took their picture. The editor itself was right.
- **Files created:** `backend/app/ocr.py`, `backend/tests/test_ocr.py`, `frontend/lib/ocr.ts`, `frontend/components/tools/ocr-tool.tsx`, `frontend/tests/ocr.spec.ts`.
- **Database changes:** none. **APIs created:** `POST /v1/jobs/ocr-pdf` and `GET /v1/jobs/{id}/text`. **APIs changed:** none.

## Phase 4, part 2: PDF to Text

- **Copies the text of a PDF,** in all pages or the ones you choose. You can compare it with each page, copy it or download it as a text file.
- **It runs fully in the browser and is free.** Nothing is uploaded, and it works without our server.
- **Paragraphs stay whole.** Lines are joined, columns are read one after another, lists and addresses keep their lines, and tables get tabs, so rows can be pasted into Excel.
- **Bangla is exact** when the PDF was typed in Unicode. Arabic and Hebrew come out in the right order too.
- **Answers in a filled form** stand next to their labels.
- **Says what it can't do:** pages that are only a picture, and pages in old Bangla fonts, are named, with a button that opens the same file in OCR PDF.
- **Files created:** `frontend/lib/pdf/to-text.ts`, `frontend/components/tools/pdf-to-text-tool.tsx`, `frontend/components/tools/read-text.tsx`, `frontend/tests/pdf-to-text.spec.ts`.
- **Database changes:** none. **APIs created or changed:** none.

## Phase 4, part 3: Scanned PDF to Word and Scanned PDF to Excel

- **Turns scans and photos into files you can edit.** Printed Bangla and English become real text, with headings, bold, sizes, colors, underlines, tables and columns. The page looks close to the scan, but straight and on white.
- **Tables become real tables.** In Excel, numbers and dates are real numbers and dates, also when they're printed in Bangla.
- **Logos, stamps, signatures and photos** stay pictures, in their places. So does a word that couldn't be read well enough, unless it's Bangla.
- **Crooked and sideways pages** are straightened, and the dark edges that copiers leave are removed. 50 pages or photos at a time, about four seconds for each.
- **Mixed files work:** pages that were typed keep their exact text.
- **PDFs with old Bangla fonts** (Bijoy), which PDF to Word refuses, can be converted here, because the letters are read by how they look.
- You can compare each page with the scan before downloading. Pages that were hard to read are named.
- **Also better in PDF to Word, Excel and PowerPoint:** blanks to write on ("Name: ____") stay lines of text instead of turning into drawings, and blocks on the right, such as the number and date of an invoice, keep their place and their lines.
- **Also better in OCR PDF:** numbers in English tables whose lines touch them, and Bangla numbers that were taken for English letters.
- **Lone digits are read a second time,** such as page numbers and single digits in narrow table cells. What still can't be read shows as a small picture in its cell, so a cell isn't empty without a sign.
- **Also fixed:** Bangla OCR, OCR PDF and Image to Text said that 200 MB fits, but the server takes 100 MB. Now they say so before the upload.
- **Files created:** `backend/app/from_scan.py`, `backend/app/scan.py`, `backend/tests/test_from_scan.py`, `frontend/components/tools/scan-form.tsx`, `frontend/components/tools/scan-to-office-tool.tsx`, `frontend/tests/scan-to-office.spec.ts`.
- **Database changes:** none. **APIs created:** `POST /v1/jobs/scan-to-word` and `POST /v1/jobs/scan-to-excel`. **APIs changed:** none.

## Test results

`npm test`: 356 passed, 2 skipped (a mouse-only test on the phone profile, and a touch-only test on the desktop one). Run on Chromium, desktop and phone sizes.

Server tests (`pytest` in `backend/`): 118 passed. Too little memory in Office to PDF was also tried 143 times on a busy machine, with good and damaged files: every answer was right.

Checked separately, on a cloud machine:

| Check | Result |
|---|---|
| Reorder, rotate, extract, merge and split 6 sample PDFs, one of them Bangla (30 outputs) | Pages look identical to the originals in a second PDF program (up to 14 pages of each, compared at reduced size). A seventh, damaged file was refused with a reason |
| The same 30 outputs in a strict checker (qpdf) | 27 clean. 3 from one file have a harmless warning, see below |
| 600-page PDF: open, save a new order, split into 300 files | 0.5 s, 0.4 s, 1.0 s. Longest freeze 0.5 s |
| 60 pages to JPG at 150 dpi | 2.5 s |
| 12-megapixel PNG to PDF | 1.8 s, with a 0.9 s freeze |
| Unlock and re-lock 38 files locked by another program (qpdf) with 128-bit RC4, 128-bit AES and 256-bit AES | Pages look identical, titles and XMP are kept, qpdf finds no problems. Locked again with a Bangla password, they open in qpdf and in PDFium, which Chrome uses |
| Number, watermark and clean 6 sample PDFs, one of them Bangla | Only the marks changed on the pages; cleaned files look identical. One file has the harmless warning described below |
| 600-page PDF: watermark, English numbers, Bangla numbers, protect, remove metadata | 0.9 s, 0.9 s, 0.9 s, 1.3 s, 0.3 s. Longest freeze 0.35 s |
| Mix 20 pages of 6 sample PDFs, one of them Bangla, in a shuffled order | Every page looks identical to its original, and qpdf finds no problems |
| Arrange 605 pages from two files | Opens in 0.2 s, merges in 0.9 s, longest freeze 0.1 s |
| Merge four files, about 196 MB in total (Phase 1) | 1.9 s, longest freeze 0.12 s |
| Compress 7 sample PDFs at Strong, one of them Bangla | 5 got smaller: by 96%, 46%, 23%, 15% and 10%. One can't get smaller and one is damaged, and the tool says so. qpdf finds no problems |
| Compress an 82 MB scanned book | Balanced: 18 MB in 13 s. Asked for 10 MB: 7.6 MB in 49 s |
| 22 kinds of picture (gray, CMYK, masks, inverted and others) before and after, in PDFium and PDF.js | Colors match on every page |
| PDF to Text on 86 PDFs, through the finished page | No crashes, 4.5 s at most. 80 gave text. The other 6 hold only pictures or nothing, and the tool says so |
| PDF to Text on five Bangla PDFs from Chrome and LibreOffice, compared with the original text | Every letter right |
| PDF to Text on 602 pages | 17 s, longest freeze 0.08 s. Cancelling works |
| Whole site in containers: compress the 82 MB book, then try to reach the internet from the server | Same result. The server can't get out, can't be reached from outside, and its folder is empty afterwards |
| Convert 98 real Office files from the test folders of open-source projects | 95 became PDFs, and 364 of the 371 words checked are in them. Six of the missing words are on hidden sheets, and one is an error code in a cell. The other three files are empty or locked, and the tool says so |
| Convert files with 20 to 200 photos, huge pictures, cropped and turned pictures, in all six Office formats and at several memory limits | Every picture is in the PDF, or the file is refused. Before, 18 of 45 photos went missing without a word |
| The same with 16-bit pictures, TIFF scans in 13 kinds of compression and color, and drawings (EMF) with a large picture inside | Every picture that LibreOffice can read is in the PDF, or the file is refused. The first version of this fix still lost a 16-bit gray picture of 34,000 × 34,000, a 16-bit TIFF and drawings of more than 200 MB, and refused 40 scanned pages that now work |
| Damage pictures at random, about 91,000 times, and make them smaller | No crash |
| Convert 118 real Office files again with the code that shrinks pictures | 113 PDFs identical to the ones before it, and the same 5 files refused |
| Convert the same document from DOCX and DOC, XLSX and XLS, PPTX and PPT | Same text, tables, pictures and number of pages |
| A document in ten scripts, among them Bangla, Hindi, Arabic, Tamil, Chinese and Japanese | Every letter is drawn, in the container too |
| Convert a 415-page Word file, a 20,000-row Excel sheet and 12 slides with large photos (54 MB), sent together to the container | Each took between 4 and 16 s |
| Files that try to read other files on the server, in the container | Nothing came through, and nothing was left behind |
| Convert 79 PDFs from the test folders of open-source projects to Word (whole documents) | 73 became Word files, all with the same number of pages as the PDF. The other six are scans without text, and the tool says so |
| Compare the first six pages of each of the 69 PDFs with text | Word keeps 94% of the words, and the pages look 90% like the original. The best-known open-source converter: 75% and 71%. PowerPoint pages look 92% alike |
| The same PDFs to Excel | 41 gave tables, and each result was looked at by eye. The others have none, and the tool says so |
| Five Bangla PDFs made by LibreOffice and Chrome, to all three formats | Correct Unicode text. The same files without their letter table are refused, not turned into wrong letters |
| A 200-page PDF to Word, Excel and PowerPoint, all at the same time | 83, 21 and 67 s. The PowerPoint file came without a preview, and the page says so |
| The three new tools in the container | Same results. Another visitor's key gets nothing, there's no way to the internet, and no file is left |
| 30 conversions in the container, two at a time, half Word to PDF and half PDF to Word | All 30 worked, and no ended programs were left behind. Before the fix, 91 piled up and conversions failed from about the 20th |
| Editor: on 86 sample PDFs, 11 of them Bangla, change one line and change it back, and delete another | 69 have lines that can be changed. In 63 the page looks exactly as before, except for the deleted line. In the other 6 the difference can't be seen (68 pixels at most). 17 are refused with a reason: scans, unusual fonts and wrong letters |
| The same 69 files in a strict checker (qpdf) | One has the harmless warning described below. The rest are as clean as they were |
| Search the five Bangla PDFs made by LibreOffice and Chrome | All 53 words are found in each |
| 600-page PDF in the editor | Opens in 0.9 s, page 600 shows in 0.2 s, saves in 0.9 s. Reading every page for a search takes 8 s, and results show as they come |
| A 54 MB scan in the editor | Opens in 1.2 s, saves in 1 s |
| Fill in nine forms: seven from open-source projects, one of them a US government form, and two of our own | Every answer, Bangla included, is read back right by a second program (pikepdf). qpdf finds no problems, apart from one warning that the government form had already |
| Change eight of those forms: rename, resize and delete fields, add a choice | All saved, and the other fields are as they were |
| Find the blanks on eight test pages: our own English and Bangla forms, the same two as scans, two real forms without their fields, a page of labels without lines, and an ordinary document | All 98 blanks were found, and nothing on the last two pages. These are the pages it was tuned on, so expect less on others |
| A 100-page form | Finds its 1,275 blanks in 26 s, with progress and a Stop button. Saves in 1.7 s and opens for filling in 1.7 s. Longest freeze 0.5 s |
| Links, bookmarks, attachments and cropping on 75 sample PDFs: save without a change, add, change and remove | All other links and bookmarks are the same as before, attached files come out whole, and no page looks different in PDFium, except for what was cut off and a paperclip that went with its file. One file has the harmless warning described below |
| 600-page PDF: Bangla footer, stamp, crop, add a bookmark | 1.0 s, 0.9 s, 0.8 s, 0.4 s. Longest freeze 0.2 s. Finding the empty margins of all 600 pages takes 13 s, with progress and a Stop button |
| Redact: a PDF that repeats one secret in 16 of its parts, among them hidden text, a shared picture, bookmarks, a comment, a form field, a script and an attachment | Nothing is left of it, in any object or stream (searched with a second program, pikepdf) |
| Redact 75 sample PDFs, each with a box on its first page | All 75 were made. The covered page has no text in PDFium, the box is black, the other pages look exactly as before, and qpdf finds no problems, apart from one file with the harmless warning described below |
| Cover every word on the first page of 75 sample PDFs, 3 Bangla PDFs and 3 turned and cropped pages | The 19 pages where the most ink touched the edge of a box, and all six others, were looked at by eye. It was table lines, colored backgrounds and logos. Letters stick out only on a scan, where the stored words don't stand exactly over the picture. The tool warns about such pages |
| 600-page PDF in Redact | Opens in 0.9 s. Search takes 7 s, and results show as they come. Ten covered pages are saved in 5 s |
| Merge 14 forms with another PDF: six from open-source projects, two of our own, and six that our tool filled in | Every answer still shows in PDFium. The only differences are arrows of dropdowns, lists without an answer, and borders that PDFium draws itself |
| Change Page Size: all 175 pages of 75 sample PDFs, to A4 | Every page has the right size. In PDFium they look as before, only a little softer where they were scaled |
| The six converters (Markdown, HTML, EPUB, JSON, CSV, tables) on 75 sample PDFs | No errors. 74 e-books pass the official EPUB checker without a remark, and 35 Excel files open in a second program with real numbers |
| Repair: 42 files that we damaged in different ways (cut off, holes, wrong index, missing start or end) | 39 opened again, with a note about what was wrong. Three hold nothing that can be read, and the tool says so. 25 healthy PDFs: nothing invented |
| Optimize for Web: 75 sample PDFs | All 75 were made. Desktop qpdf confirmed the web order in 69 of the first 72; in the other three its version counts one hint table differently, and they open normally |
| Validate Signatures: files signed with OpenSSL (RSA, elliptic curve, SHA-1, time stamps) | An unchanged file, an addition, and a change of one letter were each told apart |
| Compare Documents: a text of 6,600 words with four edits that moved every line | Exactly the four edits, in 2 s. Seven PDFs saved again by another program: no changes found |
| Markdown to PDF: 14 real files from open-source projects | All made and the pages of four looked at by eye |
| Detect Page Orientation: 75 sample PDFs | 62 all upright and one mostly written sideways, all right. The other 12 have no words that it can read, and it says so. A Chinese scan of 14 pages took 93 s before that was clear |
| Text to PDF: 2 MB in English and Bangla | 294 pages in 11 s |
| Grayscale: the same 75 PDFs, and a page with every kind of color in the PDF standard | 82 of 175 pages had color, and no page has any left. No text changed. Exception: small note icons, which the PDF reader draws itself. Slowest: 10 s for 14 full-page photos |
| OCR in the browser: 26 printed pages that we made to look scanned, in six Bangla fonts and two English ones | Wrong letters in 100: Bangla 0.7, Bangla with English 2.1, English 0. Worst: 8.4, in the font Ani |
| OCR in the browser: the server's own tests, run against the web page | All 14 that apply passed: crooked, sideways and upside-down pages, shadows, turned pages, old Bangla fonts, text from an earlier reading, blank and noisy pages |
| OCR in the browser: the 75 sample PDFs | Pages with text were left alone, two files with pictures of text were read, and the rest had nothing that can be read. One picture book in Chinese took more than 90 s before that was clear |
| OCR in the browser: six pages packed with small text | 46 s, two pages at a time |
| OCR on the server: the same 26 pages | Wrong letters in 100: Bangla 0.8, Bangla with English 3.3, English 0. Worst: 11, in the font Ani |
| OCR: read doubtful words a second time as Bangla, on the same pages | Each word that changed was wrong before, and no page got worse. With every word of three English pages doubted on purpose, one changed ("a") |
| OCR in the container: two files of 50 full pages (30 MB each) at the same time | 156 s for both. Less than 0.5 GB of memory in total, no way to the internet, and another visitor's key gets nothing |
| OCR: blank pages, dust, noise and patterns | No invented words |
| Scanned PDF to Word: 74 PDFs from the test folders of open-source projects, made to look scanned (gray, slightly turned, with noise) | 63 became Word files, 56 of them with the same number of pages. The other 11 have nothing on them that can be read, such as blank pages, and the tool says so. On average 83 of 100 words are right; most of the rest is in languages it can't read, handwriting, drawings and stress tests. Every page was compared with its scan by eye |
| Scanned PDF to Word: seven scans of our own (Bangla notice, exam results, form and newspaper page, English invoice, letter and bank statement) | All tables, logos, signatures and photos are in place, and all amounts are right. Wrong in the bank statement: one date (24 for 21 February) and two references with an O for a zero ("INTO226"). Also "Acheque" for "A cheque" and a point after a 7 |
| Scanned PDF to Excel: every cell of a table with 32 rows and 11 columns of numbers | 350 of 352 right. One digit is wrong, and one shows as a small picture |
| Scanned PDF to Excel: Bangla number tables, 132 cells in each of six fonts | 3 to 13 cells wrong, and 32 in the font Ani. Mostly missing points and commas |
| Scans with the dark frame or corner that a copier adds, and pages with a colored bar up to the edge | The frame is gone, the text is straight, and the bars stay |
| Scanned PDF to Word and to Excel at the same time, 50 full pages each | 160 s and 107 s, less than 0.9 GB of memory each |
| Copy text from pages turned by 11 angles, from -7° to 272° | Right words in the right order in PDFium and PDF.js |
| Attach a 100 MB video | 3.6 s, with a 2.3 s freeze |
| Refuse a 110 MB file; leave during an upload | Refused before it's stored; the part already sent is deleted |

## Known limitations

- Merging, splitting, and removing, copying or adding pages drop **bookmarks, fillable form fields and attached files**. The tools warn first. Answers in the fields stay as plain text, but the arrows of dropdowns and lists of choices without an answer can disappear. Moving and rotating pages keep them.
- Password-protected PDFs must go through Unlock PDF before other tools can use them.
- Unlock PDF accepts the password that opens a file, even if its owner also set restrictions, and removes both. The page tells visitors to unlock only files they have the right to change.
- Restrictions without a password to open the file can be removed by anyone, here and in most other PDF tools. They only ask apps to block an action, because such a file opens for everyone. The page says to do that only with your own files or with permission.
- PDF/A files can't be locked, because that standard forbids it. The tool explains this.
- Protected files haven't been tried in Adobe Acrobat.
- Remove Metadata leaves comments (with their authors' names), form entries and attached files. The page says so.
- Changing a PDF makes its digital signatures invalid. The tool pages say so, but the tools don't detect signatures.
- Compress PDF shrinks files that are mostly text by little. Fonts, black-and-white scans, pictures with a list of colors and pictures in special print colors aren't made smaller.
- Compressing breaks digital signatures, and may break PDF/A rules. The files haven't been tried in Adobe Acrobat.
- **PDF to Word needs a lot of memory for long files:** up to 1.4 GB for 200 dense pages. A phone may not have that. Converting fewer pages at a time helps. It hasn't been tried on a real phone.
- PDF to Word can't show the new file in the browser, and can't count its pages. In rare cases it has a page more than the PDF.
- **Office to PDF isn't a perfect copy.** LibreOffice does the work, not Microsoft Office, and the results haven't been compared with Microsoft's own PDFs. Without the same fonts, lines and pages can break in other places.
- The font warning works for DOCX, XLSX and PPTX, not for the older DOC, XLS and PPT.
- **Office to PDF makes very large pictures smaller.** When all pictures in a file together need more memory than one job may use, the largest ones lose some sharpness, and the result says so. With 45 phone photos that hardly shows; with 200 it does when you zoom in. A few enormous pictures in an old file (DOC, XLS, PPT), one PNG of more than about 200 million pixels (100 million with transparency), or a drawing (EMF) with a picture of more than about 50 million pixels inside, can still be too much, and the tool then says so instead of leaving them out. From about 15 TIFF scans of a whole page, scans get less sharp too: 40 of them had 180 dots per inch left.
- **One rare picture can still go missing without a word:** one of more than about 358 million pixels that isn't in the folder where Office keeps its pictures. LibreOffice leaves it out without asking for memory, and we don't look there.
- LibreOffice can't read TIFF pictures with 32 bits for each pixel's shade (some scientific images) at any size. They are missing from the PDF, and the tool doesn't notice.
- Office files with macros (DOCM, XLSM, PPTM), templates, and OpenDocument files aren't accepted. To convert only some pages, use Extract Pages on the new PDF.
- The real test files are mostly small and in English. Real Bangla office documents haven't been tried.
- **PDF to Word, Excel and PowerPoint, and Scanned PDF to Word and Excel, show no preview of the new file,** because a browser can't draw one. People must open it and look through it.
- **PDF to Office is a reconstruction.** A PDF doesn't say what's a table or a paragraph. Complicated layouts, forms and words set over pictures come out less well, and the result should be checked. The new files were drawn with LibreOffice, not opened in Microsoft Office.
- Words inside drawings and charts stay part of a picture. Formulas (mathematical ones too), form fields, comments and bookmarks aren't carried over.
- In PDF to Word, Excel and PowerPoint, scans stay pictures. Scanned PDF to Word and Scanned PDF to Excel are made for them. For PowerPoint, OCR PDF first and then PDF to PowerPoint works, with more to repair.
- PDF to Word, Excel and PowerPoint refuse Bangla PDFs that hold only shapes, and point to Bangla OCR. Text in Bijoy fonts keeps its font there, and Bijoy to Unicode can change the Word file afterwards. None of this was tried with a real Bijoy document, because we have none.
- **In the editor, pages with columns and large tables don't go on to the next page.** When such a page is full, a paragraph that grows covers what's under it, and the editor says so. The same goes for scans and for things that stand partly beside a paragraph and partly under it.
- **Text that goes on to the next page:** a paragraph can leave a single row behind. A deleted paragraph leaves its space empty. Added pages have no page number, and the numbers after them don't change. In a file of one page, the header can't be told from the text. Bookmarks and links to a place that moved still open the old place. Text that moved to another page loses its tags for screen readers.
- **What moves in the editor** is worked out from where things stand, so two lists side by side without lines between them can come apart. On pages with more than 4,000 drawn parts, such as maps, nothing moves. A row in the middle of a paragraph that starts with something like "1." splits it in two, and Arabic and Hebrew stay line by line.
- **Changed words are drawn on top of the page.** Words that were partly or fully hidden under something else become visible when they're changed.
- **Only real pictures can be chosen in the editor.** Logos and borders that are drawn with lines can't. Pictures inside an embedded drawing move only as a whole, and a few pictures sit in a tight frame that cuts them off when they're moved out of it.
- When Bangla changes in the middle of a word, the whole line switches to our nearest Bangla font. Text on its side, with see-through color, or inside embedded drawings can't be changed.
- Emoji and letters of scripts such as Hindi and Chinese are added as small pictures, which can't be searched. Rows with Arabic become one picture.
- The editor can't turn things by any angle, or change comments that are already in a file.
- **Finding blanks isn't perfect.** It works by shape, so unusual layouts, very faint scans and pages photographed at an angle can give wrong or missing fields. In a scan, blanks get plain names such as "Text 1", because its words can't be read until OCR (Phase 4).
- Totals and other scripts in a form don't run in our tools. Those fields are marked, so that people can fill them in themselves.
- Forms made only for Adobe's apps (XFA) can't be opened. The tool says so.
- New date fields check the format only in apps that run scripts, such as Adobe Reader. That hasn't been tried there.
- A template stays in one browser, and is lost when its data is cleared.
- New fields can't be placed in several places at once, and list boxes can be filled in but not created.
- Forms haven't been opened in Adobe Acrobat. They were checked with qpdf and with PDFium, which Chrome uses.
- Changing or deleting words in the editor isn't redaction. The same words can stand elsewhere in the file. Redact PDF is for that.
- **Pages that were redacted become pictures** at 300 dots per inch. Their words can't be selected or searched, and links on them stop working. Other pages stay as they were, with everything on them.
- **Redact can't find everything by itself.** Search can't read scans, words in pictures, or old Bangla fonts. A number typed into separate boxes of a form may not be found as one word. People must look through the new file.
- The length of a black box can hint at the word under it.
- A PDF that shares its pictures and fonts in a way we can't follow becomes pictures on every page. The result says so. None of the 75 samples needed this.
- Redacted files haven't been opened in Adobe Acrobat.
- Comments haven't been opened in Adobe Acrobat. They follow the PDF standard and show in Chrome's PDF engine.
- **Cropping hides, it doesn't delete.** The page and the result say so.
- Headers and footers go on top of what's on the page. The tool doesn't check for text that's already there.
- Links are invisible areas. Extract Links finds web addresses in the text, but doesn't turn them into links.
- Bookmarks and attached files show in desktop readers, but not in many phone apps. The new files haven't been opened in Adobe Acrobat.
- The server is one program on one machine. A restart ends the work in progress, and visitors must start again.
- When a stream's length is stored separately, pdf-lib can drop the last byte of its checksum. Pages look the same, but strict checkers show a warning.
- HEIC and WebP images aren't accepted.
- **Sign PDF adds a picture of a signature,** not a digital signature, and we make no promise about what it means in law.
- **Validate Signatures can't confirm who signed.** It has no list of trusted issuers and doesn't ask whether a certificate was withdrawn. It hasn't been tried on files signed by commercial services.
- **Compare Documents** compares words in the order of the file. Text that moved shows as removed and added, and two scans can't be compared well. Pictures and colors are only compared on pages where no word changed or moved.
- **Repair PDF can't bring back what's gone.** It names the pages that are damaged or empty.
- **Markdown to PDF** shows pictures as their description, and leaves out what HTML tags do. Formulas and diagrams stay as text.
- **HTML to PDF** is close to the page, not the same. It uses our own fonts, which look like the common ones. Shadows, turned text, moving parts, tiny background patterns and banners at the bottom of the window are left out, and a gradient becomes one color. Pages that a program builds while they load can be empty when they're stored as plain HTML.
- **Word to PDF in the browser** is close to Word, not the same. Fonts such as Cambria, Georgia and Nikosh are replaced by similar ones, so rows and pages can end somewhere else. SmartArt, a few kinds of charts (see below), and EMF, WMF and TIFF pictures are left out, and the result says so. Notes longer than a page run over its edge, text doesn't flow around the outline of a shape, and pages with text from top to bottom or with columns of different widths come out with usual rows and equal columns.
- **Excel to PDF in the browser** is close to what Excel prints, not the same. SmartArt, a few kinds of charts (see below), pictures in headers or inside a cell, and colors and icons that follow a formula are left out, and the result says so. Printed row numbers and column letters, and slanted lines, are left out without a word, and a pattern inside a cell becomes one color. Formulas aren't calculated: a file that Excel never saved can have empty cells, and the result says so. When a file doesn't say which paper it's for, it gets A4.
- **PowerPoint to PDF in the browser** is close to PowerPoint, not the same. A few kinds of charts (see below), and EMF, WMF and TIFF pictures are left out, and the result says so. Shadows, glow and 3-D effects are left out without a word. A pattern becomes one color, a gradient that follows a rectangle becomes round, and pictures as bullets become dots. Letters that stand on each other are turned instead. Tables in the less common ready-made styles can lose their colors. Fonts such as Cambria and Georgia are replaced, so a line can end somewhere else.
- **Charts in the browser** are close to Office, not the same. Surface charts are left out, and so are the new kinds of Office 2016 (maps, waterfalls, treemaps and so on) if the file has no picture of them. The result says so. 3-D charts are drawn flat, a pie with a second pie next to it becomes one pie, a pattern or a gradient becomes one color, and shapes that someone drew on top of a chart are missing, all without a word. Steps on an axis and places of labels can differ a little.
- **PDF to HTML, Markdown and EPUB** keep the content, not the look. Headings and tables are found by size and place, so some are missed.
- The new Office files and e-books haven't been opened in Microsoft Office or on an e-reader.
- Needs a browser from early 2024 or later. Not tested in Safari or Firefox, or on a real phone. Large files may exceed a phone's memory.
- The Bangla texts haven't been read by someone who speaks Bangla.
- Terms of Service, Help Center, Contact, cookie and retention policies aren't written. They need business details and a lawyer.
- The public site has no server. A rented one would add old Office files (DOC, XLS, PPT), and costs money each month.

- **OCR makes mistakes.** Clear print in the pages we made ourselves had 0 to 5 wrong letters in 100, and up to 8 in one font (Ani). No real scans or phone photos from users have been tried yet, and those will do worse. Handwriting, very blurry pictures and decorative letters can't be read.
- **Tables don't survive OCR well.** Their columns can come out one after another instead of row by row.
- A PDF in an old Bangla font keeps its old letters next to the new ones. Searching works, but copying from the PDF can still give the old letters. The text on the result page and in the text file is right. For a Word file, use Scanned PDF to Word.
- OCR reads Bangla and English only.
- **OCR in the browser is slower than on the server,** and an old phone needs longer still. It hasn't been tried on a real phone. Pages full of drawings or patterns can take a minute. Cancel works at any time.
- When a page lies upside down, Chrome copies the words of its lines in the wrong order. Other readers get them right, and so does Chrome once the page is turned.
- **Grayscale:** the small icons of notes stay yellow in some readers, because the reader draws them. Pictures stored as JPEG 2000 become JPG, so such a file can grow. Pictures above 16 megapixels get smaller.
- **Change Page Size** can't be undone from the new file, and what doesn't fit on a smaller page is only hidden, not deleted.
- **A scan turned into Word or Excel must be checked.** Every reading mistake of OCR is in it too. In some Bangla fonts, points and commas inside numbers go missing (৭.৮৫ became ৭৮৫), so compare every amount with the scan. Bangla digits can also come out as English ones that look alike (৪.৯৪ became 8.58), above all in forms with both languages.
- Scanned PDF to Word uses four common fonts for English and one for Bangla, chosen by how the letters look. Italics are lost, table lines are always black, and bold is missed where a whole page is bold. Highlighting and other pale colors behind text are kept only in tables, and technical drawings can lose parts of lines.
- Text that runs up or down the page stays a picture or comes out wrong, and boxes to tick can become letters such as "[1".
- Other languages come out as wrong letters or stay pictures.
- **PDF to Text follows the order of the file.** Charts, some forms and some tables come out in another order than you'd read them. Cells with several lines are taken apart.
- In PDF to Text, two paragraphs without a gap or an indent between them are joined when the first one happens to fill its last line. A word with its own hyphen, such as "well-known", loses it when it breaks across two lines there.
- Ticks in forms are often drawings, so PDF to Text can't show which box was ticked.

## Decisions made

- **26 December 2026: browser tools are free and unlimited.** Limits and payment apply only to tools that need a server.

## Open decisions

1. **Brand name.** A quick web search found no PDF product called Potro. That isn't a trademark or domain check.
2. **Repository visibility.** Public today.
3. **Homepage headline.** "Everything You Need to Work Smarter with PDFs" is close to iLovePDF's "Every tool you need to work with PDFs in one place" and Smallpdf's "work smarter with documents". A headline about privacy or Bangla would be more distinctive.

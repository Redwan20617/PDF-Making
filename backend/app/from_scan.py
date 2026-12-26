"""Turns a scan into a Word or Excel file: ocr.py reads the words, scan.py finds the lines and pictures, and from_pdf.py does the rest. See worker.py for how it's started."""

from collections import deque
from concurrent.futures import ThreadPoolExecutor
from functools import partial

from .from_pdf import from_pdf
from .ocr import AT_ONCE, LANGUAGES, UNSURE, draw, has_text, look_at, read, wrong_letters
from .reader import Page
from .sandbox import watch_memory
from .scan import Scan
from .worker import Refused, main, say


def read_scans(folder, language, document, chosen):
    pages, notes, waiting = [], {"pictures": [], "unsure": [], "fonts": set()}, deque()

    def finish():
        place, page, width, path, reading = waiting.popleft()
        words, sure, turned, picture = reading.result()
        if words:
            look = lambda parts, bangla: look_at(parts, "ben" if bangla else "eng", path)
            pages[place] = Scan(page, words, picture, page.width / width, turned, path.with_suffix(".hocr").read_text("utf-8"), look)
            if sure < UNSURE:
                notes["unsure"].append(page.index + 1)
        if not words or not pages[place].pieces:
            page.pieces, page.scanned, pages[place] = [], True, page
            notes["pictures"].append(page.index + 1)

    with ThreadPoolExecutor(AT_ONCE) as pool:
        for step, number in enumerate(chosen):
            say(stage="reading", step=step - len(waiting), steps=len(chosen))
            page = Page(document, number)
            pages.append(page)
            typed = has_text(page, True)
            if typed and not wrong_letters(page):
                notes["fonts"].update(page.replaced)
                continue
            picture, path = draw(page, with_text=typed), folder / f"page{number}.pgm"
            waiting.append((step, page, picture.width, path, pool.submit(read, picture, path, LANGUAGES[language], "hocr")))
            if len(waiting) > AT_ONCE:
                finish()
        while waiting:
            say(stage="reading", step=len(chosen) - len(waiting), steps=len(chosen))
            finish()
    if not any(page.pieces for page in pages):
        raise Refused("nothing_read")
    return pages, notes


if __name__ == "__main__":
    watch_memory()
    main(lambda source, output, options, max_pages: from_pdf(source, output, options, max_pages, partial(read_scans, source.parent, options["language"]), "too_many_to_read"), sockets="/tmp")

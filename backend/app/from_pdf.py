"""Turns a PDF into a Word, Excel or PowerPoint file. See worker.py for how it's started.

pages.py does the work. LibreOffice then draws the result: that shows that the file opens, and gives a preview to compare with the original.
"""

import subprocess
import time

import pypdfium2

from . import excel, powerpoint, word  # noqa: F401. All three now: once worker.py has closed the fence, a library can't read what it needs to load
from .compress import open_pdf
from .office import convert
from .pages import check, lay_out, rare, read, write
from .reader import open_document
from .sandbox import watch_memory
from .worker import Refused, choose, main, say

# What LibreOffice calls each kind, to read it and to draw it.
KINDS = {
    "word": ("MS Word 2007 XML", "writer_pdf_Export"),
    "excel": ("Calc MS Excel 2007 XML", "calc_pdf_Export"),
    "powerpoint": ("Impress MS PowerPoint 2007 XML", "impress_pdf_Export"),
}
PREVIEW_SECONDS = 40


def from_pdf(source, output, options, max_pages, read=read, too_many="too_many_to_convert"):
    kind, started = options["kind"], time.monotonic()
    with open_pdf(source) as pdf:
        count = len(pdf.pages)
    chosen = choose(options["pages"], count)
    if len(chosen) > max_pages:
        raise Refused(too_many)
    try:
        document = open_document(source)
        title = word.clean(document.get_metadata_value("Title"))
        pages, notes = read(document, chosen)
        words = [page.pieces for page in pages]
        layouts, running = lay_out(pages, words, kind)
    except pypdfium2.PdfiumError:
        raise Refused("file_damaged") from None

    say(stage="writing")
    notes |= write(layouts, running, title, options, chosen, output)

    say(stage="checking")
    drawn = draw(output, kind)
    if kind == "word" and drawn:
        for tight in (0.97, 0.94):  # a line that breaks earlier than in the PDF can push the end of a page to a new one
            if drawn[1] <= len(chosen) or time.monotonic() - started > 60:
                break
            other = output.with_name(f"tighter{output.suffix}")
            write(*lay_out(pages, words, kind), title, options, chosen, other, tight)
            again = draw(other, kind)
            if again and again[1] < drawn[1]:
                drawn = again
                other.replace(output)
    if drawn:
        drawn[0].replace(output.with_name("preview.pdf"))
    return notes | {"size": output.stat().st_size, "pages": len(chosen), "fonts": rare(notes["fonts"]), "preview": drawn[1] if drawn else 0}


def draw(file, kind):
    """The file as a PDF, and how many pages that has. None when that takes too much time or memory."""
    try:
        result = convert(file, *KINDS[kind], "pdf", PREVIEW_SECONDS)
    except (subprocess.TimeoutExpired, Refused):
        check(file, kind)
        return None
    with pypdfium2.PdfDocument(result) as document:
        return result, len(document)


if __name__ == "__main__":
    watch_memory()  # so that a preview with missing pictures isn't shown
    main(from_pdf, sockets="/tmp")

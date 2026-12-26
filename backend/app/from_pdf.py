"""Turns a PDF into a Word, Excel or PowerPoint file. See worker.py for how it's started.

reader.py reads the letters, lines and pictures of a page, layout.py works out paragraphs, tables and columns, and
word.py, excel.py and powerpoint.py each write their own kind of file. LibreOffice then draws the result: that shows
that the file opens, and gives a preview to compare with the original.
"""

import re
import subprocess
import time
from copy import copy

import docx
import openpyxl
import pptx
import pypdfium2

from . import excel, powerpoint, word
from .compress import open_pdf
from .layout import Layout
from .office import convert
from .reader import Page, open_document, readable
from .sandbox import watch_memory
from .worker import Refused, main, say

# What LibreOffice calls each kind, to read it and to draw it.
KINDS = {
    "word": ("MS Word 2007 XML", "writer_pdf_Export"),
    "excel": ("Calc MS Excel 2007 XML", "calc_pdf_Export"),
    "powerpoint": ("Impress MS PowerPoint 2007 XML", "impress_pdf_Export"),
}
READ = {"word": docx.Document, "excel": openpyxl.load_workbook, "powerpoint": pptx.Presentation}
PREVIEW_SECONDS = 40


def choose(pages, count):
    """The page numbers, counted from 0, that a text such as "1-3,7" stands for. All of them when it's empty."""
    if not pages:
        return list(range(count))
    chosen = set()
    for part in pages.split(","):
        first, _, last = part.partition("-")
        first, last = int(first), int(last or first)
        if not 1 <= first <= last <= count:
            raise Refused("invalid_options")
        chosen.update(range(first - 1, last))
    return sorted(chosen)


def read(document, chosen):
    """Reads the pages. Those whose text can't be used are left without any, and become pictures."""
    pages, notes, unreadable = [], {"pictures": [], "recognized": [], "fonts": set()}, False
    for step, number in enumerate(chosen):
        say(stage="reading", step=step, steps=len(chosen))
        page = Page(document, number)
        if page.pieces and not readable(page.pieces, page.lost):
            page.pieces, page.scanned, unreadable = [], True, True
        if page.scanned:
            notes["recognized" if page.pieces else "pictures"].append(number + 1)
        notes["fonts"].update(page.replaced)
        pages.append(page)
    if not any(page.pieces for page in pages):
        raise Refused("unreadable_text" if unreadable else "no_text")
    return pages, notes


def lay_out(pages, words, kind):
    """`words` are the words of each page. They're copied, because writing a file changes them."""
    for page, pieces in zip(pages, words):
        page.pieces = [copy(piece) for piece in pieces]
    running, taken = (None, {}) if kind == "powerpoint" else word.running_text(pages)
    return [Layout.picture(page) if page.scanned and not page.pieces else Layout(page, taken.get(n, ()), slides=kind == "powerpoint") for n, page in enumerate(pages)], running


def from_pdf(source, output, options, max_pages):
    kind, started = options["kind"], time.monotonic()
    with open_pdf(source) as pdf:
        count = len(pdf.pages)
    chosen = choose(options["pages"], count)
    if len(chosen) > max_pages:
        raise Refused("too_many_to_convert")
    try:
        document = open_document(source)
        title = word.clean(document.get_metadata_value("Title"))
        pages, notes = read(document, chosen)
        words = [page.pieces for page in pages]
        layouts, running = lay_out(pages, words, kind)
    except pypdfium2.PdfiumError:
        raise Refused("file_damaged") from None

    say(stage="writing")
    if kind == "word":
        word.Writer(title).write(layouts, running).save(output)
    elif kind == "powerpoint":
        powerpoint.Writer(title).write(layouts).save(output)
    else:
        writer = excel.Writer(title, options["tables_only"], options["one_sheet"])
        try:
            writer.write(layouts, [number + 1 for number in chosen]).save(output)
        except excel.NoTables:
            raise Refused("no_tables") from None
        notes["tables"] = writer.tables

    say(stage="checking")
    drawn = draw(output, kind)
    if kind == "word" and drawn:
        for tight in (0.97, 0.94):  # a line that breaks earlier than in the PDF can push the end of a page to a new one
            if drawn[1] <= len(chosen) or time.monotonic() - started > 60:
                break
            other = output.with_name(f"tighter{output.suffix}")
            word.Writer(title, tight).write(*lay_out(pages, words, kind)).save(other)
            again = draw(other, kind)
            if again and again[1] < drawn[1]:
                drawn = again
                other.replace(output)
    if drawn:
        drawn[0].replace(output.with_name("preview.pdf"))
    fonts = sorted(name for name in notes.pop("fonts") if not re.search(r"[\d+._-]|^Adv |^Glyph Less|^[A-Z]{2,6}$", name))  # names that mean something to people
    return notes | {"size": output.stat().st_size, "pages": len(chosen), "fonts": fonts[:10], "preview": drawn[1] if drawn else 0}


def draw(file, kind):
    """The file as a PDF, and how many pages that has. None when that takes too much time or memory."""
    try:
        result = convert(file, *KINDS[kind], "pdf", PREVIEW_SECONDS)
    except (subprocess.TimeoutExpired, Refused):
        READ[kind](file)  # fails if it's damaged
        return None
    with pypdfium2.PdfDocument(result) as document:
        return result, len(document)


if __name__ == "__main__":
    watch_memory()  # so that a preview with missing pictures isn't shown
    main(from_pdf, sockets="/tmp")

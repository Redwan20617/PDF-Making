"""From the pages of a PDF to an Office file: reader.py reads the letters, lines and pictures of a page, layout.py works out paragraphs, tables and
columns, and word.py, excel.py and powerpoint.py each write their own kind of file.

Used by from_pdf.py on the server, and by in_browser.py on a visitor's device.
"""

import re
from copy import copy
from importlib import import_module

from . import word
from .layout import Layout
from .reader import Page, readable
from .worker import Refused, say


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


def rare(fonts):
    """The names of replaced fonts that mean something to people."""
    return sorted(name for name in fonts if not re.search(r"[\d+._-]|^Adv |^Glyph Less|^[A-Z]{2,6}$", name))[:10]


def write(layouts, running, title, options, chosen, output, tight=1):
    """Saves the new file, and returns what else to say about it. Each kind has a library that takes a while to load, so only the one that's needed is."""
    if options["kind"] == "word":
        word.Writer(title, tight).write(layouts, running).save(output)
    elif options["kind"] == "powerpoint":
        from . import powerpoint

        powerpoint.Writer(title).write(layouts).save(output)
    else:
        from . import excel

        writer = excel.Writer(title, options["tables_only"], options["one_sheet"])
        try:
            writer.write(layouts, [number + 1 for number in chosen]).save(output)
        except excel.NoTables:
            raise Refused("no_tables") from None
        return {"tables": writer.tables}
    return {}


def check(file, kind):
    """Opens the new file, which fails if it's damaged."""
    library, name = {"word": ("docx", "Document"), "excel": ("openpyxl", "load_workbook"), "powerpoint": ("pptx", "Presentation")}[kind]
    with open(file, "rb") as data:
        getattr(import_module(library), name)(data)

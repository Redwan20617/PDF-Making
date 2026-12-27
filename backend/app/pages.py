"""From the pages of a PDF to paragraphs, tables and columns: reader.py reads the letters, lines and pictures of a page, and layout.py works out the rest.

Used by from_pdf.py on the server, and by in_browser.py on a visitor's device.
"""

import re
from copy import copy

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

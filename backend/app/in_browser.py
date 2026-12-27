"""PDF to Word on a visitor's own device. frontend/scripts/word-worker.js starts Python there and calls `to_word`.

The same as from_pdf.py, but there's no LibreOffice to draw the result and count its pages. So lines always get a little
less high: that kept the number of pages in 68 of 69 documents, and full height did in 65.
"""

import ctypes
import json

import docx
import pypdfium2
import pypdfium2.raw as pdfium

from . import word
from .pages import lay_out, rare, read
from .reader import open_document
from .worker import Refused, choose, say

missing = []  # which Chinese, Japanese or Korean fonts this PDF needs, but doesn't hold
fonts = pdfium.FPDF_SYSFONTINFO(version=1)


@dict(fonts._fields_)["MapFont"]
def asked(_, weight, italic, charset, *others):
    """PDFium asks for a font. A browser has none to give, and then PDFium leaves out each of those letters that stands alone. For Latin letters it has its own."""
    if charset in (128, 129, 134, 136):
        missing.append(charset)


fonts.MapFont = asked
pdfium.FPDF_SetSystemFontInfo(fonts)


def to_word(source, output, pages):
    """Answers in JSON: what from_pdf() says about the new file, or an `error`."""
    try:
        return json.dumps(convert(source, output, pages))
    except Refused as error:
        return json.dumps({"error": str(error)})
    except pypdfium2.PdfiumError:
        return json.dumps({"error": "file_damaged"})
    except MemoryError:
        return json.dumps({"error": "too_complex"})


def convert(source, output, pages):
    missing.clear()
    with open_document(source) as document:
        chosen = choose(pages, len(document))
        found, notes = read(document, chosen)
        if missing:
            raise Refused("missing_fonts")
        layouts, running = lay_out(found, [page.pieces for page in found], "word")
        say(stage="writing")
        word.Writer(word.clean(document.get_metadata_value("Title")), 0.97).write(layouts, running).save(output)
    docx.Document(output)  # fails if it's damaged
    return notes | {"pages": len(chosen), "fonts": rare(notes["fonts"])}

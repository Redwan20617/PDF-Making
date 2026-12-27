"""PDF to Word, Excel and PowerPoint on a visitor's own device. frontend/scripts/python-worker.js starts Python there and calls `to_office`.

The same as from_pdf.py, but there's no LibreOffice to draw the result and count its pages. So lines in Word always get a
little less high: that kept the number of pages in 68 of 69 documents, and full height did in 65.
"""

import ctypes
import json

import pypdfium2
import pypdfium2.raw as pdfium

from . import word
from .pages import check, lay_out, rare, read, write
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


def to_office(source, output, options):
    """`options` and the answer are JSON: what from_pdf() says about the new file, or an `error`."""
    try:
        return json.dumps(convert(source, output, json.loads(options)))
    except Refused as error:
        return json.dumps({"error": str(error)})
    except pypdfium2.PdfiumError:
        return json.dumps({"error": "file_damaged"})
    except MemoryError:
        return json.dumps({"error": "too_complex"})


def convert(source, output, options):
    missing.clear()
    with open_document(source) as document:
        chosen = choose(options["pages"], len(document))
        found, notes = read(document, chosen)
        if missing:
            raise Refused("missing_fonts")
        layouts, running = lay_out(found, [page.pieces for page in found], options["kind"])
        say(stage="writing")
        notes |= write(layouts, running, word.clean(document.get_metadata_value("Title")), options, chosen, output, 0.97)
    check(output, options["kind"])
    return notes | {"pages": len(chosen), "fonts": rare(notes["fonts"])}

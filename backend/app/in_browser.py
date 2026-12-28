"""PDF to Word, Excel and PowerPoint on a visitor's own device, from scans too. frontend/scripts/python-worker.js starts Python there and calls `to_office`.

The same as from_pdf.py and from_scan.py, but there's no LibreOffice to draw the result and count its pages. So lines in
Word always get a little less high: that kept the number of pages in 68 of 69 documents, and full height did in 65.
"""

import ctypes
import json
from concurrent.futures import Future
from pathlib import Path
from tempfile import TemporaryDirectory

import pypdfium2
import pypdfium2.raw as pdfium
from PIL import Image

from . import scan, tess, word
from .pages import check, lay_out, rare, read, write
from .reader import Page, open_document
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
    """`options` and the answer are JSON: what from_pdf() says about the new file, or an `error`. With a `language`, it's from a scan: call `read_with` first."""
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
    with open_document(source) as document, TemporaryDirectory() as folder:
        chosen = choose(options["pages"], len(document))
        if "language" in options:
            found, notes = scan.read_scans(Path(folder), options["language"], document, chosen, OneByOne, 0)
        else:
            found, notes = read(document, chosen)
            if missing:
                raise Refused("missing_fonts")
        say(stage="writing")
        layouts, running = lay_out(found, [page.pieces for page in found], options["kind"])
        notes |= write(layouts, running, word.clean(document.get_metadata_value("Title")), options, chosen, output, 0.97)
    del found, layouts, running  # makes room to open the new file
    check(output, options["kind"])
    return notes | {"pages": len(chosen), "fonts": rare(notes["fonts"])}


class OneByOne:
    """In place of a pool of threads, which a browser doesn't have here."""

    @staticmethod
    def submit(work, *more):
        done = Future()
        done.set_result(work(*more))
        return done


def read_with(reader):
    """Puts JavaScript in the place of what Python can't do in a browser: start Tesseract, and join the letters of a Bangla word."""
    latin = scan.written

    def tesseract(path, way, *more):
        pictures = path.read_text().splitlines() if path.suffix == ".txt" else [str(path)]
        tsv, hocr = reader.read(" ".join(pictures), more[1], way)
        path.with_suffix(".tsv").write_text(f"\n{tsv}", "utf-8")  # the program starts with a line of names
        if "hocr" in more:  # a second reading must not replace what's known about the page
            path.with_suffix(".hocr").write_text(hocr, "utf-8")

    def written(text, font, bold, size):
        if not tess.BANGLA.search(text):
            return latin(text, font, bold, size)
        data, *area = reader.draw(text, bold, size)
        return Image.frombytes("L", area, data.to_bytes())

    def page(document, number):
        made = Page(document, number)
        if missing and made.pieces and not made.scanned:  # what a scanner stored doesn't show, so it needs no font
            raise Refused("missing_fonts")
        return made

    tess.tesseract, tess.way_up, scan.written, scan.Page = tesseract, lambda path: None, written, page

"""Turns a scan into a Word or Excel file: tess.py reads it, scan.py finds the lines and pictures, and from_pdf.py does the rest. See worker.py for how it's started."""

from concurrent.futures import ThreadPoolExecutor
from functools import partial

from .from_pdf import from_pdf
from .sandbox import watch_memory
from .scan import read_scans
from .worker import main

AT_ONCE = 2  # pages


def from_scan(source, output, options, max_pages):
    with ThreadPoolExecutor(AT_ONCE) as pool:
        return from_pdf(source, output, options, max_pages, partial(read_scans, source.parent, options["language"], pool=pool, at_once=AT_ONCE), "too_many_to_read")


if __name__ == "__main__":
    watch_memory()
    main(from_scan, sockets="/tmp")

"""Limits, each of which can be changed with an environment variable of the same name."""

import os
import tempfile
from pathlib import Path


def number(name, default):
    return int(os.environ.get(name, default))


# Outside /tmp on a public server: LibreOffice may remove files there, though not read them (sandbox.py).
DATA_DIR = Path(os.environ.get("DATA_DIR", Path(tempfile.gettempdir()) / "potro"))

MAX_MB = number("MAX_MB", 100)  # keep `uploadBytes` in frontend/lib/limits.ts the same
MAX_PAGES = number("MAX_PAGES", 2000)
CONVERT_PAGES = number("CONVERT_PAGES", 200)  # at a time, from PDF to Office. Keep `convertPages` in limits.ts the same
OCR_PAGES = number("OCR_PAGES", 50)  # at a time, because reading a picture is slow. Keep `ocrPages` in limits.ts the same
UPLOAD_SECONDS = number("UPLOAD_SECONDS", 300)  # the site also stops after five minutes

WORKERS = number("WORKERS", 2)
WORKER_SECONDS = number("WORKER_SECONDS", 180)
OCR_SECONDS = number("OCR_SECONDS", 480)  # for the same reason. A page full of text takes about 6, and two are read at once
WORKER_MB = number("WORKER_MB", 1536)  # memory for one file. Allow WORKERS times this, plus 300 MB

MAX_JOBS = number("MAX_JOBS", 40)  # on the server at once, finished ones too, so disk use stays below MAX_JOBS x MAX_MB x 3
JOBS_PER_VISITOR = number("JOBS_PER_VISITOR", 5)  # at once
JOBS_PER_HOUR = number("JOBS_PER_HOUR", 60)  # for each visitor. Many people can share one address
KEEP_MINUTES = number("KEEP_MINUTES", 30)  # after a visitor was last heard from. `keepMinutes` in limits.ts must match

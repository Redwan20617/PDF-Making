"""What the programs that open visitors' files have in common. jobs.py starts one for each file: `python -m app.compress`,
`app.office` or `app.from_pdf`, with the input, the output, the options as JSON, and the limits.

Progress and the result are printed as one line of JSON each.
"""

import json
import sys
import tempfile
import traceback
from pathlib import Path

from .sandbox import restrict


class Refused(Exception):
    """The file can't be used. The message is a code for the API."""


def say(**line):
    print(json.dumps(line), flush=True)


def main(work, sockets=None):
    source, output, options, *limits = sys.argv[1:]
    memory_mb, seconds, output_mb, max_pages = map(int, limits)
    source = Path(source)
    tempfile.tempdir = str(source.parent)  # the only folder this process will have
    restrict(memory_mb, seconds, output_mb, source.parent, sockets)
    try:
        say(result=work(source, Path(output), json.loads(options), max_pages))
    except Refused as error:
        say(error=str(error))
    except MemoryError:
        say(error="too_complex")
    except Exception as error:  # the message could quote the document, so only its type and place are passed on
        place = traceback.extract_tb(error.__traceback__)[-1]
        say(error="failed", type=f"{type(error).__name__} in {Path(place.filename).name}:{place.lineno}")

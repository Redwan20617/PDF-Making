"""What the programs that open visitors' files have in common. jobs.py starts one for each file: `python -m app.compress`
or `python -m app.office`, with the input, the output, the options as JSON, and the limits.

Progress and the result are printed as one line of JSON each.
"""

import json
import sys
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
    restrict(memory_mb, seconds, output_mb, source.parent, sockets)
    try:
        say(result=work(source, Path(output), json.loads(options), max_pages))
    except Refused as error:
        say(error=str(error))
    except MemoryError:
        say(error="too_complex")
    except Exception as error:  # the message could quote the document, so only its type is passed on
        say(error="failed", type=type(error).__name__)

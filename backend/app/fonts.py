"""Fonts: which ones people have, what to use for the others, and how wide text gets in them."""

import re
from functools import lru_cache
from pathlib import Path

from PIL import ImageFont

# What Windows, macOS and Office bring along, and the Bangla fonts people in Bangladesh install.
KNOWN = set(
    """arial, arial black, arial narrow, arial unicode ms, aptos, bahnschrift, book antiqua, bookman old style, calibri, calibri light, cambria, cambria math, candara,
    century, century gothic, century schoolbook, comic sans ms, consolas, constantia, corbel, courier new, franklin gothic book, franklin gothic medium, garamond, georgia,
    gill sans mt, helvetica neue, impact, lucida console, lucida sans, lucida sans unicode, microsoft sans serif, palatino linotype, perpetua, rockwell, segoe ui, sylfaen, symbol,
    tahoma, times new roman, trebuchet ms, tw cen mt, verdana, webdings, wingdings, wingdings 2, wingdings 3, vrinda, shonar bangla, nirmala ui, sutonnyomj,
    solaimanlipi, nikosh, nikoshban, kalpurush, siyam rupali, adorsholipi""".replace("\n    ", " ").split(", ")
)
BIJOY = re.compile(r"(?<!O)MJ$|\bANSI$")  # old Bangla fonts, which draw Bangla for the codes of Latin letters. `isBijoy` in lib/office.ts is the same
SANS = re.compile(r"(?i)sans|gothic|grotes|helvet|roboto|lato|inter|mont|poppins|nunito|ubuntu|raleway|futura|avenir|myriad|frutiger|univers|dejavu|noto(?!.*serif)|cmss|vera|rubik|barlow|oswald|manrope|geist")
SERIF = re.compile(r"(?i)serif|roman|minion|times|baskerville|bodoni|caslon|palat|bookman|charter|utopia|merriweather|playfair|garamond|sabon|bembo|crimson|cormorant|spectral|libertin|stix")
FILES = {"Arial": "LiberationSans", "Arial Narrow": "LiberationSansNarrow", "Times New Roman": "LiberationSerif", "Courier New": "LiberationMono", "Calibri": "Carlito", "Cambria": "Caladea"}


def usable(name, flags):
    """This font, or one like it when most people don't have it."""
    if name.lower() in KNOWN or BIJOY.search(name):  # in any other font, Bijoy's letters mean nothing
        return name
    if flags & 1 or re.search(r"(?i)mono|code|typewriter", name):
        return "Courier New"
    if re.search(r"(?i)narrow|condensed|compressed", name):
        return "Arial Narrow"
    if SANS.search(name):
        return "Arial"
    return "Times New Roman" if SERIF.search(name) or flags & 2 else "Arial"


@lru_cache(1)
def files():
    return {path.name: str(path) for path in Path("/usr/share/fonts").rglob("*.ttf") if path.name.startswith((*FILES.values(), "NotoSerifBengali"))}


@lru_cache(64)
def opened(name, bold, italic):
    if name not in FILES:
        return None
    path = files().get(f"{FILES[name]}-{'Bold' * bold + 'Italic' * italic or 'Regular'}.ttf")
    return ImageFont.truetype(path, 100, layout_engine=ImageFont.Layout.BASIC) if path else None


@lru_cache(20000)
def width(style, text):
    """How wide a text is in points, or None for a font that isn't here to measure."""
    font = opened(style.font, style.bold, style.italic)
    return font.getlength(text) * style.size / 100 if font else None

"""Reads what is on a PDF page. A PDF only says where each letter, line and picture goes, so this collects them, and
layout.py works out the paragraphs and tables.

Every position is in points from the top left corner of the page as a person sees it.
"""

import ctypes
import math
import re
from dataclasses import dataclass, field, replace
from functools import lru_cache
from typing import NamedTuple

import pypdfium2
import pypdfium2.raw as pdfium

from .fonts import BIJOY, usable

TEXT, PATH, IMAGE, SHADING, FORM = 1, 2, 3, 4, 5
SPACE = 0.12  # a gap this wide, as part of the font size, is a space. Lines set tight have narrow ones.


class Box(NamedTuple):
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def width(self):
        return self.x1 - self.x0

    @property
    def height(self):
        return self.y1 - self.y0

    @property
    def middle(self):
        return (self.x0 + self.x1) / 2, (self.y0 + self.y1) / 2

    def holds(self, point, slack=0.0):
        return self.x0 - slack <= point[0] <= self.x1 + slack and self.y0 - slack <= point[1] <= self.y1 + slack

    def touches(self, other, slack=0.0):
        return self.x0 - slack <= other.x1 and other.x0 <= self.x1 + slack and self.y0 - slack <= other.y1 and other.y0 <= self.y1 + slack

    def cut(self, other):
        return Box(max(self.x0, other.x0), max(self.y0, other.y0), min(self.x1, other.x1), min(self.y1, other.y1))


def around(boxes):
    x0, y0, x1, y1 = zip(*boxes)  # done for every letter, so this way matters
    return Box(min(x0), min(y0), max(x1), max(y1))


class Style(NamedTuple):
    font: str
    size: float
    bold: bool = False
    italic: bool = False
    color: str = "000000"


@dataclass(slots=True, eq=False)
class Piece:
    """A word, or part of one, in one style."""

    text: str
    box: Box
    base: float  # the line the letters stand on
    style: Style
    angle: int = 0  # how far it's turned clockwise
    space: bool = False  # whether a space follows
    link: str = ""
    raised: int = 0  # 1 for superscript, -1 for subscript
    underline: bool = False
    strike: bool = False
    marker: str = ""  # the color behind it
    figure: object = None  # a small picture that stands in a line of text


@dataclass(slots=True, eq=False)
class Rule:
    """A straight line, across or down."""

    box: Box
    color: str
    width: float
    objects: list = field(default_factory=list)  # their places in Page.everything


@dataclass(slots=True, eq=False)
class Shape:
    """A filled rectangle, a picture, or any other drawing."""

    box: Box
    kind: str  # "fill", "image" or "art"
    color: str = ""
    objects: list = field(default_factory=list)
    order: int = 0


# Names inside PDFs, and what Office calls the same font or one like it.
FONTS = {
    "arialmt": "Arial", "helvetica": "Arial", "nimbussanl": "Arial", "nimbussans": "Arial", "liberationsans": "Arial", "arialunicodems": "Arial Unicode MS",
    "timesnewroman": "Times New Roman", "timesnewromanps": "Times New Roman", "timesnewromanpsmt": "Times New Roman", "times": "Times New Roman", "timesroman": "Times New Roman",
    "nimbusromno9l": "Times New Roman", "nimbusroman": "Times New Roman", "liberationserif": "Times New Roman", "tinos": "Times New Roman",
    "courier": "Courier New", "couriernewps": "Courier New", "couriernewpsmt": "Courier New", "nimbusmonl": "Courier New", "liberationmono": "Courier New",
    "carlito": "Calibri", "caladea": "Cambria", "symbolmt": "Symbol", "simsun": "SimSun", "nsimsun": "NSimSun", "microsoftyahei": "Microsoft YaHei",
    "dejavusans": "DejaVu Sans", "dejavuserif": "DejaVu Serif", "dejavusansmono": "DejaVu Sans Mono", "freesans": "FreeSans", "freeserif": "FreeSerif",
}  # fmt: skip
WEIGHTS = re.compile(r"(?i)[-, ]?(bolditalic|boldoblique|semibold|demibold|extrabold|bold|heavy|black|italic|oblique|regular|roman|medium|light|thin|book|medi|regu|ital|(ps)?mt|ps)$")


@lru_cache(4096)
def font_of(name, flags, weight):
    """The name Office uses, and whether it's bold or italic. PDFium's weight is a guess, and often wrong."""
    name = re.sub(r"^[A-Z]{6}\+", "", name)
    low = name.lower()
    bold = bool(flags & 1 << 18) or bool(re.search(r"bold|heavy|black|demi|\.bi?(\+|$)", low)) or bool(re.match(r"(cmbx|cmssbx|sfbx|.*-medi)", low))
    italic = bool(flags & 64) or bool(re.search(r"italic|oblique|cmti|cmmi|sfti|-regular[a-z]*ital|\.b?i(\+|$)", low))
    if re.fullmatch(r"(cid)?font(\+?f)?\d*|", low):  # no name to go by, so by how thick its letters are
        bold = bold or 700 <= weight <= 1200
    plain = re.sub(r"[^a-z0-9]", "", low)
    if known := FONTS.get(plain):
        return known, bold, italic
    if not name or re.match(r"(?i)(cm|sf|lm|ec|tc|msam|msbm|eu[a-z]m|ntx|tx)[a-z]*\d+$|(cid)?font\d*$|[a-z]\d+$|t\d+_\d+$", low):
        return ("Courier New" if flags & 1 or re.match("cmtt|sftt", low) else "Arial" if re.match("cmss|sfss", low) or name and not flags & 2 and not re.match("cm|sf|lm", low) else "Times New Roman"), bold, italic
    while (short := WEIGHTS.sub("", name)) and short != name:
        name = short
        if known := FONTS.get(re.sub(r"[^a-z0-9]", "", name.lower())):  # after each step, because "Roman" isn't always a style
            return known, bold, italic
    if " " not in name and not re.search("(MJ|BAN|Lipi)$", name):  # "SegoeUI" and "NotoSerifBengali" are written with spaces in Office, "SolaimanLipi" isn't
        name = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name)
    return name, bold, italic


def text_from(call, *arguments):
    """Asks PDFium for a text: first how long it is, then the text itself."""
    size = call(*arguments, None, 0) + 1  # some of its answers count the zero at the end, and some don't
    buffer = ctypes.create_string_buffer(size)
    call(*arguments, buffer, size)
    return buffer.value


def color_of(call, thing):
    r, g, b, a = (ctypes.c_uint() for _ in range(4))
    if not call(thing, r, g, b, a) or not a.value:
        return None
    if a.value < 255:  # see-through colors, as they look on white paper
        r, g, b = (ctypes.c_uint(round(255 - (255 - c.value) * a.value / 255)) for c in (r, g, b))
    return f"{r.value:02X}{g.value:02X}{b.value:02X}"


@lru_cache(1)
def opened(document, index):
    """A page, and everything on it. PDFium keeps the pictures of an open page in memory, often some megabytes, so a page is closed when
    another is needed. When it's opened again its objects have other addresses, but the same places in this list."""
    page = document[index]
    return page, list(within(page.raw, pdfium.FPDFPage_CountObjects(page.raw), pdfium.FPDFPage_GetObject, (1, 0, 0, 1, 0, 0)))


def within(parent, count, get, outer, depth=0):
    """The objects of a page or a form, each with its kind, its matrix and the one around it."""
    for number in range(count):
        thing = get(parent, number)
        kind = pdfium.FPDFPageObj_GetType(thing)
        matrix = pdfium.FS_MATRIX()
        pdfium.FPDFPageObj_GetMatrix(thing, matrix)
        inner = combine((matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f), outer)
        yield thing, kind, inner, outer
        if kind == FORM and depth < 8:
            yield from within(thing, pdfium.FPDFFormObj_CountObjects(thing), pdfium.FPDFFormObj_GetObject, inner, depth + 1)


class Page:
    """Everything on one page."""

    labels = 400  # the most letters that can belong to a drawing. More is text with a drawing behind it

    def __init__(self, document, index):
        self.document, self.index = document, index
        self.width, self.height = self.page.get_size()
        left, bottom, right, top = self.page.get_cropbox()
        turn = self.page.get_rotation()
        self.turn = turn
        self.place = {
            0: lambda x, y: (x - left, top - y),
            90: lambda x, y: (y - bottom, x - left),
            180: lambda x, y: (right - x, y - bottom),
            270: lambda x, y: (top - y, right - x),
        }[turn]
        self.paper = Box(0, 0, self.width, self.height)
        self.rules, self.shapes = [], []
        self.texts = {}  # what we know about each text object
        self.replaced = {}  # fonts that most people don't have, and what we use for them
        self.lost = 0  # letters that can't be known
        self.real, self.wide = {}, {}  # the real text behind some of them, and where all shapes of such a text are
        self.look()
        self.pieces, self.hidden = self.read()
        del self.texts, self.real, self.wide  # only of use while reading, and they'd fill the memory in a long document
        self.scanned = not self.pieces and any(s.kind == "image" and s.box.width * s.box.height > 0.6 * self.width * self.height for s in self.shapes)
        if self.scanned and readable(self.hidden):  # a scan whose text was recognised before, and lies invisible on top
            self.pieces, self.hidden, self.shapes = [replace(piece, style=piece.style._replace(color="000000")) for piece in self.hidden], [], []
        self.add_links()

    page = property(lambda self: opened(self.document, self.index)[0])
    everything = property(lambda self: opened(self.document, self.index)[1])

    # Drawings and pictures

    def box(self, points):
        x, y = zip(*(self.place(*point) for point in points))
        return Box(min(x), min(y), max(x), max(y))

    def look(self):
        for number, (thing, kind, inner, outer) in enumerate(self.everything):
            if kind == TEXT:
                if real := real_text(thing):
                    self.real[address(thing)] = real
                    self.wide.setdefault(real[0], []).append(self.box(corners(thing, outer)))
            elif kind == PATH:
                self.path(number, thing, inner, outer)
            elif kind in (IMAGE, SHADING):
                if kind == IMAGE:
                    points = [apply(inner, *corner) for corner in ((0, 0), (1, 0), (0, 1), (1, 1))]
                else:
                    points = corners(thing, outer)
                box = self.box(points).cut(self.clip(thing, outer))
                if box.width > 1 and box.height > 1:
                    self.shapes.append(Shape(box, "image" if kind == IMAGE else "art", objects=[number], order=number))

    def clip(self, thing, outer):
        """The part of the page that this object is allowed to draw on."""
        clip = pdfium.FPDFPageObj_GetClipPath(thing)
        seen = self.paper
        for number in range(max(0, min(20, pdfium.FPDFClipPath_CountPaths(clip))) if clip else 0):
            points = []
            for segment in range(min(200, pdfium.FPDFClipPath_CountPathSegments(clip, number))):
                x, y = ctypes.c_float(), ctypes.c_float()
                pdfium.FPDFPathSegment_GetPoint(pdfium.FPDFClipPath_GetPathSegment(clip, number, segment), x, y)
                points.append(apply(outer, x.value, y.value))
            if points:
                seen = seen.cut(self.box(points))
        return seen

    def path(self, number, thing, matrix, outer):
        mode, stroke = ctypes.c_int(), ctypes.c_int()
        pdfium.FPDFPath_GetDrawMode(thing, mode, stroke)
        filled = color_of(pdfium.FPDFPageObj_GetFillColor, thing) if mode.value else None
        drawn = color_of(pdfium.FPDFPageObj_GetStrokeColor, thing) if stroke.value else None
        if mode.value and not filled and not color_known(thing):  # filled with a pattern, which is often a picture
            self.shapes.append(Shape(self.box(corners(thing, outer)).cut(self.clip(thing, outer)), "art", objects=[number], order=number))
            return
        if not filled and not drawn:
            return
        parts, straight = [], True
        count = pdfium.FPDFPath_CountSegments(thing)
        for place in range(min(count, 4000)):
            segment = pdfium.FPDFPath_GetPathSegment(thing, place)
            x, y = ctypes.c_float(), ctypes.c_float()
            pdfium.FPDFPathSegment_GetPoint(segment, x, y)
            point = self.place(*apply(matrix, x.value, y.value))
            kind = pdfium.FPDFPathSegment_GetType(segment)
            if kind == pdfium.FPDF_SEGMENT_MOVETO:
                parts.append([point])
            elif parts:
                straight &= kind == pdfium.FPDF_SEGMENT_LINETO
                parts[-1].append(point)
            if pdfium.FPDFPathSegment_GetClose(segment) and parts:
                parts[-1].append(parts[-1][0])
        parts = [part for part in parts if len(part) > 1]
        if not parts:
            return
        width = ctypes.c_float()
        pdfium.FPDFPageObj_GetStrokeWidth(thing, width)
        thick = max(0.25, width.value * math.sqrt(abs(matrix[0] * matrix[3] - matrix[1] * matrix[2])))
        whole = around((x, y, x, y) for part in parts for x, y in part)
        clip = self.clip(thing, outer)
        seen = whole.cut(clip)
        if seen.width < -1 or seen.height < -1:
            return
        level = straight and all(abs(a[0] - b[0]) < 0.6 or abs(a[1] - b[1]) < 0.6 for part in parts for a, b in zip(part, part[1:]))
        if not level and len(parts) == 1 and min(seen.width, seen.height) > 6 and area(parts[0]) > 0.88 * whole.width * whole.height:
            x0, y0, x1, y1 = seen  # a box with round corners
            parts, level = [[(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]], True
        if not level or count >= 4000:
            if max(seen.width, seen.height) > 0.5:
                self.shapes.append(Shape(seen, "art", filled or drawn, [number], number))
            return
        boxes = [around((x, y, x, y) for x, y in part).cut(clip) for part in parts]
        if filled:
            for box, part in zip(boxes, parts):
                if min(box.width, box.height) <= 3 and max(box.width, box.height) > 1:
                    self.rules.append(Rule(box, filled, max(0.25, min(box.width, box.height)), [number]))
                elif len(set(part)) > 5:
                    self.shapes.append(Shape(box, "art", filled, [number], number))
                elif box.width > 0 and box.height > 0:
                    self.shapes.append(Shape(box, "fill", filled, [number], number))
        if drawn:
            for part in parts:
                for a, b in zip(part, part[1:]):
                    box = around(((*a, *a), (*b, *b))).cut(clip)
                    if max(box.width, box.height) > 1:
                        self.rules.append(Rule(box, drawn, thick, [number]))

    # Letters

    def about(self, thing, page, number):
        """The style of a text object, how it's turned, and whether it's invisible."""
        matrix = pdfium.FS_MATRIX()
        pdfium.FPDFText_GetMatrix(page, number, matrix)
        zero, along = self.place(0, 0), self.place(matrix.a, matrix.b)
        turned = math.degrees(math.atan2(along[1] - zero[1], along[0] - zero[0]))
        size = pdfium.FPDFText_GetFontSize(page, number) * math.hypot(matrix.c, matrix.d)
        font = pdfium.FPDFTextObj_GetFont(thing)
        name = text_from(pdfium.FPDFFont_GetBaseFontName, font).decode("utf-8", "replace")
        flags = pdfium.FPDFFont_GetFlags(font)
        name, bold, italic = font_of(name, flags, pdfium.FPDFFont_GetWeight(font))
        wanted = name
        if pdfium.FPDFText_GetUnicode(page, number) < 0x250:  # other scripts keep their font, because no other may have their letters
            name = usable(name, flags)
        if wanted != name or BIJOY.search(name):
            self.replaced[wanted] = name
        mode = pdfium.FPDFTextObj_GetTextRenderMode(thing)
        color = color_of(pdfium.FPDFPageObj_GetStrokeColor if mode == 1 else pdfium.FPDFPageObj_GetFillColor, thing)
        return Style(name, round(size * 2) / 2 or 0.5, bold, italic, color or "000000"), round(turned) % 360, mode in (3, 7) or not color

    def read(self):
        """All text, as pieces in the order the PDF draws them. Text that can't be seen comes separately."""
        textpage = self.page.get_textpage()  # has a name, because PDFium's answers stop when it's closed
        page = textpage.raw
        shown, hidden, spans = [], [], {}
        last, half, guess = None, 0, False
        spaced = None  # whether a scanner wrote real spaces in the text it recognised. Then its letters can stand loosely
        x, y, loose = ctypes.c_double(), ctypes.c_double(), pdfium.FS_RECTF()
        count = pdfium.FPDFText_CountChars(page)
        for number in range(count):
            code = pdfium.FPDFText_GetUnicode(page, number)
            thing = pdfium.FPDFText_GetTextObject(page, number)
            if not thing or pdfium.FPDFText_IsGenerated(page, number) == 1:
                guess = code == 32  # PDFium thinks that there's a space here
                continue
            key = address(thing)
            about = self.texts.get(key)
            if about is None:
                about = self.texts[key] = self.about(thing, page, number)
            style, angle, unseen = about
            real = self.real.get(key)
            if not pdfium.FPDFText_GetLooseCharBox(page, number, loose):
                continue
            pdfium.FPDFText_GetCharOrigin(page, number, x, y)
            box = self.box(((loose.left, loose.bottom), (loose.right, loose.top)))
            base = self.place(x.value, y.value)
            place = tidy(box, base, style.size, angle)
            start, end = ends(place, angle)
            if unseen and spaced is None:
                spaced = sum(pdfium.FPDFText_GetUnicode(page, n) == 32 and pdfium.FPDFText_IsGenerated(page, n) != 1 for n in range(count)) > 0.08 * count
            enough, guess = (0.3 if unseen and spaced else 0.04 if guess else SPACE) * style.size, False
            if real:
                # Several shapes can share one real text. PDFium's own reading of these repeats letters.
                if not (piece := spans.get(real[0])):
                    place = around((place, *(Box(b.x0, place.y0, b.x1, place.y1) if angle in (0, 180) else Box(place.x0, b.y0, place.x1, b.y1) for b in self.wide[real[0]])))
                    start, end = ends(place, angle)
                    if last and start - last[3] >= enough:
                        last[0].space = True
                    text = real[1].strip()
                    piece = spans[real[0]] = Piece(text, place, base[1], style, angle, space=real[1] != text and real[1].endswith(" "))
                    if text:
                        (hidden if unseen else shown).append(piece)
                last = (piece, about, across(base, angle), max(ends(piece.box, angle)[1], last[3] if last else 0))
                continue
            if 0xD800 <= code < 0xDC00:  # some letters, such as those of formulas, come in two halves
                half = code
                continue
            if 0xDC00 <= code < 0xE000:
                code = 0x10000 + (half - 0xD800) * 0x400 + code - 0xDC00 if half else 0xFFFD
            half = 0
            letter = LETTERS.get(code) or chr(code)
            if letter.isspace() or code in (0x200B, 0xFEFF) or (code == 0x00AD and not BIJOY.search(style.font)):  # which is a letter in Bijoy
                if last and letter.isspace():
                    last[0].space = True
                last = None
                continue
            if pdfium.FPDFText_IsHyphen(page, number) == 1:  # a hyphen that ends a line has a code of its own
                letter = "-"
            elif code < 32:  # the number of a shape, not a letter
                self.lost += 1
                continue
            if last and last[1] == about and abs(across(base, angle) - last[2]) < 0.2 * style.size and -0.5 * style.size < start - last[3] < enough:
                last[0].text += letter
                last[0].box = around((last[0].box, place))
                last = (last[0], about, last[2], end)
            else:
                near = last and abs(across(base, angle) - last[2]) < 0.2 * style.size and start - last[3] < style.size
                if last and start - last[3] >= (max(enough, 0.3 * style.size) if letter in ",.;:!?)।" else enough):
                    last[0].space = True
                if near and letter in MARKS and last[0].style._replace(font=style.font, bold=style.bold) == style:
                    style = last[0].style  # programs often take these from another font than the Bangla around them
                piece = Piece(letter, place, base[1], style, angle)
                (hidden if unseen else shown).append(piece)
                last = (piece, about, across(base, angle), end)
        near = Box(-2, -2, self.width + 2, self.height + 2)
        return [piece for piece in shown if near.holds(piece.box.middle)], [piece for piece in hidden if near.holds(piece.box.middle)]

    def add_links(self):
        position, link = ctypes.c_int(0), pdfium.FPDF_LINK()
        while pdfium.FPDFLink_Enumerate(self.page.raw, position, link):
            action = pdfium.FPDFLink_GetAction(link)
            if not action or pdfium.FPDFAction_GetType(action) != pdfium.PDFACTION_URI:
                continue
            address = text_from(pdfium.FPDFAction_GetURIPath, self.document.raw, action).decode("utf-8", "replace")
            rect = pdfium.FS_RECTF()
            if re.match(r"(?i)(https?://|mailto:|tel:)[^\s<>\"]+$", address) and pdfium.FPDFLink_GetAnnotRect(link, rect):
                area = self.box(((rect.left, rect.bottom), (rect.right, rect.top)))
                for piece in self.pieces:
                    if area.holds(piece.box.middle, 1):
                        piece.link = address

    # Pictures of parts of the page

    def picture(self, box, objects=None, dpi=200, clear=False):
        """Draws part of the page. With `objects`, only those; `clear` leaves the paper see-through."""
        box = box.cut(self.paper)
        scale = min(dpi / 72, 3000 / max(box.width, box.height, 1))
        only = set(objects) if objects is not None else None
        off = [thing for number, (thing, kind, *_) in enumerate(self.everything) if only is not None and kind != FORM and number not in only]
        for thing in off:
            pdfium.FPDFPageObj_SetIsActive(thing, 0)
        try:
            crop = (box.x0, max(0, self.height - box.y1), max(0, self.width - box.x1), box.y0)
            return self.page.render(scale=scale, crop=crop, fill_color=(255, 255, 255, 0 if clear else 255), rev_byteorder=False, may_draw_forms=objects is None).to_pil()
        finally:
            for thing in off:
                pdfium.FPDFPageObj_SetIsActive(thing, 1)


    def ink(self, box, objects):
        """The part of a box where something can be seen. Pictures often have white edges."""
        picture = self.picture(box, objects, 72).convert("L").point(lambda shade: 255 * (shade < 250))
        seen = picture.getbbox()
        if not seen:
            return None
        across, down = box.width / picture.width, box.height / picture.height
        return Box(box.x0 + seen[0] * across, box.y0 + seen[1] * down, box.x0 + seen[2] * across, box.y0 + seen[3] * down)


MARKS = ",.;:!?()[]{}/'\"‘’“”।-–—"
LETTERS = {0xFB00: "ff", 0xFB01: "fi", 0xFB02: "fl", 0xFB03: "ffi", 0xFB04: "ffl", 0xFB05: "st", 0xFB06: "st", 0x00A0: " ", 0xF0B7: "•", 0xF0A7: "▪", 0xF0D8: "➢", 0xF0FC: "✓", 0xF0A8: "☐"}


def color_known(thing):
    return pdfium.FPDFPageObj_GetFillColor(thing, *(ctypes.c_uint() for _ in range(4)))


def area(points):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, [*points[1:], points[0]]))) / 2


def corners(thing, matrix):
    x0, y0, x1, y1 = (ctypes.c_float() for _ in range(4))
    pdfium.FPDFPageObj_GetBounds(thing, x0, y0, x1, y1)
    return [apply(matrix, x, y) for x in (x0.value, x1.value) for y in (y0.value, y1.value)]


def real_text(thing):
    """What a PDF says its shapes stand for ("ActualText"), which is how Bangla usually stays readable."""
    for index in range(pdfium.FPDFPageObj_CountMarks(thing)):  # the outermost one stands for everything inside it
        mark = pdfium.FPDFPageObj_GetMark(thing, index)
        length = ctypes.c_ulong()  # as bytes, because PDFium's text version of this call drops half of every letter
        if pdfium.FPDFPageObjMark_GetParamBlobValue(mark, b"ActualText", None, 0, length) and length.value:
            buffer = ctypes.create_string_buffer(length.value)
            pdfium.FPDFPageObjMark_GetParamBlobValue(mark, b"ActualText", ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)), length.value, length)
            return address(mark), pdf_text(buffer.raw)


def pdf_text(value):
    """The three ways a PDF writes a text."""
    for mark, code in ((b"\xfe\xff", "utf-16-be"), (b"\xff\xfe", "utf-16-le"), (b"\xef\xbb\xbf", "utf-8")):
        if value.startswith(mark):
            return value[len(mark) :].decode(code, "replace").rstrip("\0")
    return value.decode("latin-1")


def address(pointer):
    return ctypes.cast(pointer, ctypes.c_void_p).value


def combine(inner, outer):
    a, b, c, d, e, f = inner
    g, h, i, j, k, l = outer  # noqa: E741
    return a * g + b * i, a * h + b * j, c * g + d * i, c * h + d * j, e * g + f * i + k, e * h + f * j + l


def apply(matrix, x, y):
    a, b, c, d, e, f = matrix
    return a * x + c * y + e, b * x + d * y + f


def tidy(box, base, size, angle):
    """The same height for every letter of a size, because fonts disagree about their own."""
    if angle == 0:
        return Box(box.x0, base[1] - 0.8 * size, box.x1, base[1] + 0.2 * size)
    if angle == 90:
        return Box(base[0] - 0.2 * size, box.y0, base[0] + 0.8 * size, box.y1)
    if angle == 270:
        return Box(base[0] - 0.8 * size, box.y0, base[0] + 0.2 * size, box.y1)
    return box


def ends(box, angle):
    """Where a piece starts and ends in the direction it's read."""
    return {90: (box.y0, box.y1), 180: (-box.x1, -box.x0), 270: (-box.y1, -box.y0)}.get(angle, (box.x0, box.x1))


def across(point, angle):
    return point[0] if angle in (90, 270) else point[1]


BANGLA_BROKEN = re.compile(r"(?<![\u0980-\u09ff])[\u0981-\u0983\u09bc\u09be-\u09cd\u09d7]|[\u09be-\u09cc][\u09be-\u09cc\u09cd]|[\u0980-\u09ff][\x21-\x26\x2b\x3c-\x3e\x5b-\x60\x7b-\x7e0-9]+[\u0980-\u09ff]")


def readable(pieces, lost=0):
    """Whether the text says what the page shows. Many PDFs hold shapes with no letters behind them, or wrong ones."""
    text = "".join(piece.text + " " * piece.space for piece in pieces)
    letters = len(re.sub(r"\s", "", text))
    lost += sum(char in "\ufffd\ufffe\uffff" or "\ue000" <= char <= "\uf8ff" or "\x80" <= char < "\xa0" for char in text)
    bangla = [word for word in text.split() if re.search(r"[\u0980-\u09ff]", word)]
    broken = sum(bool(BANGLA_BROKEN.search(word)) or "\ufffe" in word for word in bangla)
    short = sum(len(re.sub(r"[^\u0980-\u09ff]", "", word)) <= 2 for word in bangla)  # few real words are, but torn ones are
    return letters > 0 and lost <= 0.1 * letters and broken <= max(1, 0.04 * len(bangla)) and (len(bangla) < 12 or short <= 0.3 * len(bangla))


def open_document(path):
    return pypdfium2.PdfDocument(path)

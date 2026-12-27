"""A page that's a picture, as layout.py needs it. reader.Page does the same for a page that was typed.

Tesseract gives the words and where they stand. The lines, the pictures, and the size and weight of the letters are found
here, in the straightened picture that it read.
"""

import math
import re
import statistics
from collections import deque
from dataclasses import dataclass
from functools import lru_cache
from itertools import groupby, pairwise

from PIL import Image, ImageChops, ImageColor, ImageDraw, ImageFilter, ImageFont, ImageOps, ImageStat

from . import fonts
from .layout import clusters
from .reader import Box, Page, Piece, Rule, Shape, Style, around
from .tess import BANGLA, DPI, LANGUAGES, UNSURE, Word, draw, has_text, look_at, read, wrong_letters
from .worker import Refused, say

LIGHT = "FFFFFF"  # letters on a dark ground
BANGLA_FONT = "Nirmala UI"  # comes with Windows
DARK, PALE = 170, 232  # of 255. Lines of a table are often no darker than PALE, and paper is lighter
SHORTEST = round(0.3 * DPI)  # line. Longer than the strokes of most letters
THICKEST = round(0.05 * DPI)
COUNT = re.compile(r"[-+]?[\d.,:]*\d[\d.,:]*%?")  # in any script
LINE = re.compile(r"class='ocr_(?:line|caption|header|textfloat)'[^>]*title=\"bbox (\d+) (\d+) (\d+) (\d+)(?:; textangle \d+)?; baseline (\S+) (\S+);")
PHOTO = re.compile(r"class='ocr_photo'[^>]*title=\"bbox (\d+) (\d+) (\d+) (\d+)")


@dataclass(slots=True, eq=False)
class Part:
    """Words that follow each other on a line with no wide gap. Everything is in pixels."""

    words: list
    base: float  # the line the letters stand on
    size: float
    thick: float  # how much thicker the letters are than drawn ones
    bangla: bool
    bold: bool = False

    @property
    def letters(self):
        return sum(len(word.text) for word in self.words)


class Line:
    def __init__(self, words, bases):
        """`bases` says for each line that Tesseract found where its letters stand: how much that slants, and how far it is above the bottom."""
        self.words, box = words, outline(words)
        near = min(bases, key=lambda other: sum(abs(a - b) for a, b in zip(other, box)), default=box)
        slope, up = bases.get(near, (0, 0))
        self.base = lambda x: near[3] + up + slope * (x - near[0])


class Scan:
    scanned, hidden, lost = False, (), 0
    labels = 100  # fewer than on a typed page, because lines around text are found less well

    def __init__(self, page, words, picture, scale, angle, about, look):
        """`picture` is what Tesseract read: the page turned by `angle`, `scale` points to a pixel. `about` is its hOCR,
        which tells where the lines of text and the photos are. `look` reads small pictures, in Bangla or not."""
        self.page, self.angle, self.replaced = page, angle, {}
        self.width, self.height = (page.height, page.width) if round(angle / 90) % 2 else (page.width, page.height)
        self.paper = Box(0, 0, self.width, self.height)
        self.unit = 1 / scale
        left, top = (picture.width * scale - self.width) / 2, (picture.height * scale - self.height) / 2
        self.place = lambda box: Box(box[0] * scale - left, box[1] * scale - top, box[2] * scale - left, box[3] * scale - top)
        wider = picture.filter(ImageFilter.MinFilter(3))
        edges = ImageChops.subtract(picture.filter(ImageFilter.BoxBlur(15)), wider).point(lambda shade: 255 * (shade > 12))
        ink, pale = (wider.point(lambda shade: 255 * (shade < most)) for most in (DARK, PALE))
        self.pieces, shadow = [], lambda box: self.is_shadow(box, pale)
        photos = [Box(*map(int, found)) for found in PHOTO.findall(about)]
        photos = [photo for photo in photos if photo.width < 0.9 * picture.width or photo.height < 0.9 * picture.height]  # the dark frame that a copier adds
        bases = {tuple(map(int, found[:4])): (float(found[4]), float(found[5])) for found in LINE.findall(about)}
        words = [word for word in words if not re.fullmatch("[_—–-]{2,}", word.text)]  # a line to write on
        lines = [Line(apart(line), bases) for _, line in groupby(words, lambda word: word.line)]
        lines = [line for line in lines if not any(photo.holds(outline(line.words).middle) for photo in photos)]
        rules = [rule for rule in lines_of(ink, edges) if not any(photo.holds(rule.middle) for photo in photos) and not any(part_of(rule, line) for line in lines)]
        bangla = sum(bool(BANGLA.search(word.text)) for word in words) / max(1, len(words))
        for line in lines:  # what's nearly always wrong stays visible as a picture. Bangla is mostly right even then
            line.words = [trimmed(word, rules) for word in line.words if (word.sure >= (40 if re.search(r"\w", word.text) else 60) or bangla > 0.05 and BANGLA.search(word.text)) and not any(is_rule(word, rule) for rule in rules)]
            line.words = [word for word in line.words if word.sure >= 80 or len(word.text) > 2 or COUNT.fullmatch(word.text) or not alone(word, line.words)]
            line.words = [word for word in line.words if word.text]
        lines = [line for line in lines if line.words and sure(line.words) >= 45]
        single = [[word] for line in lines for word in line.words]
        loose = [box for box in pictures_in(ink, single, rules, photos, shadow) if not any(outline(word).touches(box, 0.03 * DPI) for word in single)]
        lines += [new for new in missed(picture, loose, rules, look, bangla > 0.5) if not belongs(new.words[0], lines)]
        dark = ImageOps.invert(picture)
        for rule in rules:  # they'd make the letters next to them look thicker
            ImageDraw.Draw(dark).rectangle(rule, fill=0)
        parts = self.measure(lines, dark)
        self.rules = [Rule(self.place(rule), "000000", max(0.5, (min(rule.width, rule.height) - 4) * scale)) for rule in rules]
        self.shapes, self.pieces = [], [piece for part in parts for piece in self.write(part)]
        colors, tints = [], []
        for box in pictures_in(pale, [part.words for part in parts], rules, photos, shadow):
            plain = one_color(self.picture(self.place(box).cut(self.paper)))
            cell = plain and (cell_around(box, rules) or heading(box, rules))
            tint = plain and ImageColor.getcolor("#" + plain, "L") > DARK
            tints += [box] * bool(tint)
            if tint and not cell:
                continue  # without lines it can't be told from a shadow
            self.shapes.append(Shape(self.place(cell or box).cut(self.paper), "fill" if plain else "image", plain and known(plain, colors, 40)))
        for box in pictures_in(ink, [part.words for part in parts], rules, [], shadow) if tints else ():  # words on them that weren't read
            if any(tint.holds(box.middle) for tint in tints):
                self.shapes.append(Shape(self.place(box).cut(self.paper), "image", ""))
        for shape in self.shapes:
            if shape.kind == "fill":
                self.divide(shape.box)
            else:  # a straight stroke of a logo is in its picture
                self.rules = [rule for rule in self.rules if shape.box.cut(rule.box) != rule.box or any(other is not rule and other.box.touches(rule.box, 3) for other in self.rules)]
        self.paint()

    def is_shadow(self, box, pale):
        """A scanner leaves gray strips along the edges of the page, or a frame around it. What's printed there is colored
        or bigger."""
        area = self.place(box).cut(self.paper)
        if min(area.width, area.height) < 1:  # a crooked page sticks out once its text is straight
            return True
        turn, wide, high = math.radians(self.angle), pale.width / 2, pale.height / 2
        corners = [(x * math.cos(turn) - y * math.sin(turn), x * math.sin(turn) + y * math.cos(turn)) for x in (box.x0 - wide, box.x1 - wide) for y in (box.y0 - high, box.y1 - high)]
        if all(abs(x) < self.page.width * self.unit / 2 - 12 and abs(y) < self.page.height * self.unit / 2 - 12 for x, y in corners):
            return False
        full = ImageStat.Stat(pale.crop(tuple(map(int, box)))).mean[0] / 255
        return (full < 0.5 or full * min(box.width, box.height) < 0.5 * DPI) and not colorful(one_color(self.picture(area)))

    def divide(self, bar):
        """The lines between columns can't be seen on a colored heading. They go on through it where each column has its own words."""
        lines = sorted((rule for rule in self.rules if rule.box.width < rule.box.height and bar.x0 + 3 < rule.box.middle[0] < bar.x1 - 3 and abs(rule.box.y0 - bar.y1) < 4), key=lambda rule: rule.box.x0)
        places = [bar.x0, *(rule.box.middle[0] for rule in lines), bar.x1]
        words = [piece for piece in self.pieces if bar.holds(piece.box.middle)]
        for rule, before, place, after in zip(lines, places, places[1:], places[2:]):
            left, right = ([piece for piece in words if a < piece.box.middle[0] < b] for a, b in ((before, place), (place, after)))
            if left and right and min(piece.box.x0 for piece in right) - max(piece.box.x1 for piece in left) > 0.6 * left[0].style.size:
                rule.box = rule.box._replace(y0=bar.y0)

    def measure(self, lines, dark):
        """The lines, cut at wide gaps, with the size and weight of their letters."""
        parts = []
        self.latin = font_of([word for line in lines for word in line.words if not BANGLA.search(word.text)], dark)
        for line in lines:
            box, size = outline(line.words), self.size(line.words, False)
            size = size or 0.75 * box.height
            cuts = [0, *(n for n, (a, b) in enumerate(pairwise(line.words), 1) if b.left - a.left - a.width > 1.1 * size), len(line.words)]
            for a, b in pairwise(cuts):
                words = line.words[a:b]
                base = line.base(outline(words).middle[0])
                thick = [(stem(dark.crop(tuple(outline([word])))) / usual, len(word.text)) for word in words if (usual := drawn_stem(word.text, self.latin, round(size)))]
                if len(words) > 1 and len(words[0].text) == 1 and len(thick) == len(words) and thick[0][0] > 2:  # as solid as only a dot is
                    words[0] = words[0]._replace(text="•")
                parts.append(Part(words, base, size, median(thick), 2 * sum(bool(BANGLA.search(word.text)) for word in words) > len(words)))
        for bangla in (True, False):
            same = [part for part in parts if part.bangla == bangla]
            usual = median([(part.thick, part.letters) for part in same])
            for part in same:
                part.bold = part.letters > 1 and part.thick > 1.2 * usual
        for _, line in groupby(parts, lambda part: part.words[0].line):  # its words nearly always have one size
            line = list(line)
            sizes = [self.size(part.words, part.bold) for part in line]
            whole = median([(size, part.letters) for part, size in zip(line, sizes) if size]) or line[0].size
            for part, size in zip(line, sizes):
                part.size = size if part.letters > 3 and size and not 0.7 < size / whole < 1.4 else whole
        rest = parts
        while rest:  # nearly the same size is the same size, the one that most letters have
            near = {size: [part for part in rest if abs(part.size / size - 1) < (0.06 if part.letters > 20 and not part.bangla else 0.12)] for size in {part.size for part in rest}}
            most = max(near, key=lambda size: sum(part.letters for part in near[size]))
            size = median([(part.size, part.letters) for part in near[most]])
            rest = [part for part in rest if part not in near[most]]
            for part in near[most]:
                part.size = size
        return parts

    def size(self, words, bold):
        """The size of the letters in pixels, by how wide the words are."""
        return median([(size_of(word, self.latin, bold), len(word.text)) for word in words if natural(word.text, self.latin, bold)])

    def write(self, part):
        size = max(4, round(part.size / self.unit * 2.04) / 2)  # the picture's edges are soft, so words look 2% narrower
        for word in part.words:
            box = self.place((word.left, 0, word.left + word.width, part.base))
            style = Style(BANGLA_FONT if BANGLA.search(word.text) else self.latin, size, part.bold)
            yield Piece(word.text, Box(box.x0, box.y1 - 0.8 * size, box.x1, box.y1 + 0.2 * size), box.y1, style, space=word is not part.words[-1])

    def paint(self):
        """Gives the words their colors."""
        colors, color = ["000000"], "000000"
        for piece in self.pieces:
            if len(piece.text) > 2 or color == LIGHT:
                color = letter_color(self.picture(piece.box, erase=False))
                if color == LIGHT and not any(shape.kind == "fill" and shape.box.holds(piece.box.middle) for shape in self.shapes):
                    color = "000000"  # it couldn't be seen
                color = known(color, colors, 120)
            piece.style = piece.style._replace(color=color)

    def ink(self, box, objects):
        return box

    def picture(self, box, objects=None, dpi=DPI, clear=False, erase=True):
        """Part of the page in color, on white paper. The words that are written as text are taken out, because they come on top."""
        scale = dpi / 72
        whole = drawn(self.page, scale, self.angle)
        left, top = (whole.width - self.width * scale) / 2, (whole.height - self.height * scale) / 2
        place = lambda box: tuple(round(value * scale + (top if n % 2 else left)) for n, value in enumerate(box))
        part, (x, y, _, _) = whole.crop(place(box)), place(box)
        for piece in self.pieces if erase else ():
            if piece.box.touches(box):
                x0, y0, x1, y1 = place(piece.box)
                around_it = Box(x0 - x - 3, y0 - y - 3, x1 - x + 3, y1 - y + 3).cut(Box(0, 0, *part.size))
                if min(around_it.width, around_it.height) > 0:
                    part.paste(tuple(ImageStat.Stat(part.crop(around_it)).median), around_it)
        return part


@lru_cache(1)
def drawn(page, scale, angle):
    picture = page.document[page.index].render(scale=scale).to_pil().convert("RGB")
    paper = [max(range(128, 256), key=picture.getchannel(band).histogram().__getitem__) for band in "RGB"]  # its usual color, which becomes white
    picture = picture.point([min(255, round(shade * 255 / white)) for white in paper for shade in range(256)])
    return picture.rotate(angle, Image.Resampling.BICUBIC, expand=True, fillcolor="white")


def known(color, colors, apart):
    """The color that nearly is this one, if there was one before."""
    color = next((other for other in colors if sum(abs(a - b) for a, b in zip(bytes.fromhex(color), bytes.fromhex(other))) < apart), color)
    colors.append(color)
    return color


def one_color(picture):
    """The color of a picture that has only one, such as the bar behind a heading."""
    color = ImageStat.Stat(picture).median
    apart = min(40, (765 - sum(color)) / 6)  # for a pale color, halfway to white
    off = ImageChops.difference(picture, Image.new("RGB", picture.size, tuple(color))).convert("L").point(lambda shade: 255 * (shade > apart))
    return "%02X%02X%02X" % tuple(color) if ImageStat.Stat(off).mean[0] < 0.08 * 255 and sum(color) < 690 else ""


def colorful(color):
    parts = bytes.fromhex(color) or [0]
    return max(parts) - min(parts) > 60


def letter_color(picture):
    """The color of the letters in a picture of a word: that of its strongest pixels."""
    gray = picture.convert("L")
    if ImageStat.Stat(gray).median[0] < 110:
        return LIGHT
    shades, count = gray.histogram(), 0
    for edge, pixels in enumerate(shades):
        count += pixels
        if count > 0.05 * picture.width * picture.height:
            break
    color = ImageStat.Stat(picture, gray.point(lambda shade: 255 * (shade <= edge))).mean
    if max(color) - min(color) < 60:
        return "000000"
    strength = 225 / (255 - min(color))  # thin strokes come out paler than their ink
    return "".join(f"{max(0, round(255 - (255 - part) * strength)):02X}" for part in color)


def outline(line):
    return around((word.left, word.top, word.left + word.width, word.top + word.height) for word in line)


def sure(line):
    return sum(word.sure * len(word.text) for word in line) / sum(len(word.text) for word in line)


def apart(line):
    """Tesseract sometimes makes a Bangla word so wide that it covers the next ones."""
    line = list(line)
    return [word._replace(width=min(word.width, after.left - word.left - 3)) if after and word.left < after.left - 3 else word for word, after in zip(line, [*line[1:], None])]


def median(values):
    """The median of (value, weight)."""
    return statistics.median([value for value, weight in values for _ in range(weight)]) if values else 0


# Letters


@lru_cache(64)
def face_of(bangla, font, bold, size):
    face = fonts.opened(font, bold, False)
    if bangla:
        path = fonts.files().get(f"NotoSerifBengali-{'Bold' if bold else 'Regular'}.ttf")
        face = ImageFont.truetype(path) if path else None
    return face and face.font_variant(size=size)


def written(text, font, bold, size):
    """A picture of a word in white on black, as large as its ink and 4 pixels more on each side. None without a font for it."""
    if not (face := face_of(bool(BANGLA.search(text)), font, bold, size)):
        return None
    x0, y0, x1, y1 = map(round, face.getbbox(text))
    picture = Image.new("L", (x1 - x0 + 8, y1 - y0 + 8))
    ImageDraw.Draw(picture).text((4 - x0, 4 - y0), text, 255, face)
    return picture


@lru_cache(10_000)
def natural(text, font, bold=False):
    """How wide the ink of a word is at a size of one point, or how high for a single letter."""
    picture = written(text, font, bold, 100)
    return ((picture.width if len(text) > 1 else picture.height) - 8) / 100 if picture else 0


def size_of(word, font, bold=False):
    return (word.width if len(word.text) > 1 else word.height) / natural(word.text, font, bold)


def drawn_stem(text, font, size):
    """What `stem` is for a word in letters that aren't bold."""
    picture = written(text, font, False, max(8, size))
    return stem(picture.filter(ImageFilter.GaussianBlur(0.8))) if picture else 0


def font_of(words, dark):
    """The common font whose letters look most like these."""
    words = sorted((word for word in words if len(word.text) > 3 and word.sure > 85), key=lambda word: -len(word.text))[:40]

    def alike(font):
        return sum(likeness(dark.crop(tuple(outline([word]))), written(word.text, font, False, 48)) for word in words)

    return max(("Times New Roman", "Arial", "Calibri", "Courier New"), key=alike) if fonts.opened("Arial", False, False) else "Times New Roman"


def likeness(found, drawn):
    found = found.crop(found.point(lambda shade: 255 * (shade > 90)).getbbox())
    pair = [picture.filter(ImageFilter.GaussianBlur(2)) for picture in (drawn, ImageOps.expand(found.resize((drawn.width - 8, drawn.height - 8)), 4))]
    both, one, two = (ImageStat.Stat(picture) for picture in (ImageChops.multiply(*pair), *pair))
    return (255 * both.mean[0] - one.mean[0] * two.mean[0]) / max(1, one.stddev[0] * two.stddev[0])  # how they go together, at most 1


def stem(dark):
    """How thick the upright strokes of a word are, in pixels: its ink, by how often a row goes from white to black."""
    changes = ImageStat.Stat(ImageChops.difference(dark.crop((1, 0, dark.width, dark.height)), dark.crop((0, 0, dark.width - 1, dark.height)))).sum[0]
    return 2 * ImageStat.Stat(dark).sum[0] / changes if changes else 0


# Lines and pictures


def lines_of(ink, edges):
    """The dark lines, and those that are only a bit darker than what's around them, if they make a grid."""
    dark, faint = ([rules_in(picture, flat) for flat in (True, False)] for picture in (ink, edges))
    grid = [[rule for rule in faint[n] if sum(rule.touches(other, 6) for other in faint[1 - n]) > 1] for n in (0, 1)]
    return [rule for n in (0, 1) for rule in (*grid[n], *(rule for rule in dark[n] if not any(rule.touches(other, 3) for other in grid[n])))]


def rules_in(ink, flat):
    """Long straight strokes that run across, or down. They may slant a little, and have small gaps."""
    if not flat:
        ink = ink.transpose(Image.Transpose.TRANSPOSE)
    wide = ink.width + 1  # with a white edge, so that no stroke goes on in the next row
    rows = ImageOps.expand(ink, (0, 0, 1, 0), 0).tobytes()
    strokes, open_ = [], []
    for found in re.finditer(rb"\xff{%d,}" % SHORTEST, rows):
        y, x0 = divmod(found.start(), wide)
        x1 = x0 + len(found[0])
        open_ = [stroke for stroke in open_ if stroke[4] >= y - 2]
        near = [stroke for stroke in open_ if stroke[0] <= x1 + 15 and x0 <= stroke[1] + 15]
        if near:
            stroke = near[0]
            for other in near[1:]:  # they turned out to be one
                stroke[:] = min(stroke[0], other[0]), max(stroke[1], other[1]), stroke[2] + other[2], stroke[3] + other[3], y
                open_.remove(other)
                strokes.remove(other)
        else:
            stroke = [x0, x1, 0, 0, y]
            open_.append(stroke)
            strokes.append(stroke)
        stroke[:] = min(stroke[0], x0), max(stroke[1], x1), stroke[2] + x1 - x0, stroke[3] + (x1 - x0) * y, y
    done = []
    for x0, x1, area, weight, _ in strokes:
        thick = area / (x1 - x0)
        if thick <= THICKEST and x1 - x0 > 6 * thick:
            y = weight / area + 0.5
            box = Box(x0, y - thick / 2, x1, y + thick / 2)
            done.append(box if flat else Box(box.y0, box.x0, box.y1, box.x1))
    return done


def part_of(rule, line):
    """Whether this is a stroke of a letter in this line: most Bangla words have a long one on top, and the feet of letters
    can touch each other. What's lower is an underline."""
    box = outline(line.words)
    if rule.width > rule.height:
        if rule.x0 < box.x0 + 3 and rule.x1 > box.x1 - 3 and rule.middle[1] > box.y0 + 0.8 * box.height:
            return False  # an underline that Tesseract took for a part of the word
        under = sum(max(0, min(rule.x1, word.left + word.width) - max(rule.x0, word.left)) for word in line.words)
        return under > 0.7 * rule.width and box.y0 - 2 < rule.middle[1] < line.base(rule.middle[0]) + 0.05 * box.height
    return rule.height < 1.3 * box.height and any(word.left < rule.middle[0] < word.left + word.width and box.y0 < rule.middle[1] < box.y1 for word in line.words)


def is_rule(word, rule):
    """Whether this "word" is a line of a table, which Tesseract took for a | or a 1."""
    return len(word.text) < 3 and rule.height > rule.width and word.width < 3 * rule.width + 6 and rule.x0 - 6 < word.left + word.width / 2 < rule.x1 + 6 and rule.y0 < word.top + word.height / 2 < rule.y1


def trimmed(word, rules):
    """A word without the line of a table beside it, which Tesseract often takes for its last letter, as in "19.44]"."""
    near = lambda x: any(rule.height > rule.width and abs(rule.middle[0] - x) < word.height and rule.y0 < word.top + word.height / 2 < rule.y1 for rule in rules)
    text = word.text.rstrip("|]}") if near(word.left + word.width) else word.text
    return word._replace(text=text.lstrip("|[{_") if near(word.left) else text)


def alone(word, line):
    return not any(other is not word and max(other.left - word.left - word.width, word.left - other.left - other.width) < word.height for other in line)


def missed(picture, boxes, rules, look, bangla):
    """The numbers that Tesseract didn't see on the page, such as a single digit in a cell. On their own, without the lines
    around them, it reads them well."""
    clear = picture.copy()
    for rule in rules:
        ImageDraw.Draw(clear).rectangle((rule.x0 - 2, rule.y0 - 2, rule.x1 + 2, rule.y1 + 2), fill=255)
    boxes = [box for box in boxes if 0.05 * DPI < box.height < 0.25 * DPI and box.width < DPI][:500]
    found = look([clear.crop((box.x0 - 3, box.y0 - 3, box.x1 + 3, box.y1 + 3)) for box in boxes], bangla) if boxes else []
    return [
        Line([Word(again[0].text, again[0].sure, (0, n), *map(round, (box.x0 + 1, box.y0 + 1, max(2, box.width - 2), box.height - 2)))], {})
        for n, (box, again) in enumerate(zip(boxes, found))
        if len(again) == 1 and again[0].sure > 70 and COUNT.fullmatch(again[0].text) and bool(BANGLA.search(again[0].text)) == bangla
        and (bangla or again[0].text != "0" or box.width < 0.8 * box.height)  # a circle to tick
    ]


def belongs(digit, lines):
    """Whether a word that was read has this digit already, and only its box is too small, such as for the ১ of ১৫,৫০০. Then the box grows."""
    middle = outline([digit]).middle[1]
    for line in lines:
        for n, word in enumerate(line.words):
            gap, same = (word.left - digit.left - digit.width, word.text.startswith) if digit.left < word.left else (digit.left - word.left - word.width, word.text.endswith)
            if gap < 0.3 * word.height and word.top < middle < word.top + word.height and same(digit.text):
                x0, y0, x1, y1 = outline([word, digit])
                line.words[n] = word._replace(left=x0, top=y0, width=x1 - x0, height=y1 - y0)
                return True
    return False


def pictures_in(ink, lines, rules, photos, shadow):
    """What's left when the words and lines are gone: photos, logos, stamps, signatures and drawn bullets."""
    left = ink.copy()
    pen = ImageDraw.Draw(left)
    for box in [*(Box(box.x0 - 3, box.y0 - 3, box.x1 + 3, box.y1 + 3) for box in map(outline, lines)), *(Box(rule.x0 - 3, rule.y0 - 3, rule.x1 + 3, rule.y1 + 3) for rule in rules)]:
        pen.rectangle(box, fill=0)
    small = left.reduce(8).point(lambda shade: 255 * (shade > 40))
    wide, rows = small.width + 1, ImageOps.expand(small, (0, 0, 1, 0), 0).tobytes()
    parts = [Box(8 * (found.start() % wide), 8 * (found.start() // wide), 8 * (found.start() % wide + len(found[0])), 8 * (found.start() // wide + 1)) for found in re.finditer(rb"\xff+", rows)] + photos
    grid = [rule for rule in rules if sum(rule.touches(other, 6) for other in rules if (rule.width > rule.height) != (other.width > other.height)) > 1]
    cells = {}
    for part in parts:  # what's in two cells isn't one picture
        x, y = part.middle
        cells.setdefault(tuple(rule.x0 < x < rule.x1 and rule.y0 < y if rule.width > rule.height else rule.y0 < y < rule.y1 and rule.x0 < x for rule in grid), []).append(part)
    done = []
    for box in [around(parts[n] for n in group) for parts in cells.values() for group in clusters(parts, 24)]:
        inked = left.crop(tuple(map(int, box))).getbbox()
        if not inked:
            continue
        box = Box(box.x0 + inked[0], box.y0 + inked[1], box.x0 + inked[2], box.y0 + inked[3])
        long = max(box.width, box.height)
        line = min(box.width, box.height) <= THICKEST and long > SHORTEST
        speck = long < 0.06 * DPI or long < 0.12 * DPI and any(outline(words).touches(box, 8) for words in lines)
        if line or speck and not starts_line(box, lines) or shadow(box):  # a pale line, or a bit of a letter
            continue
        done.append(box)
    return done


def cell_around(box, rules):
    """The cell that a color fills, between the nearest lines on all sides."""
    x, y = box.middle
    flat = [rule.middle[1] for rule in rules if rule.width > rule.height and rule.x0 < x < rule.x1]
    upright = [rule.middle[0] for rule in rules if rule.height > rule.width and rule.y0 < y < rule.y1]
    if min(upright, default=x) < x < max(upright, default=x) and min(flat, default=y) < y < max(flat, default=y):
        cell = Box(max(place for place in upright if place < x), max(place for place in flat if place < y), min(place for place in upright if place > x), min(place for place in flat if place > y))
        return cell if box.height > 0.6 * cell.height else None


def heading(box, rules):
    """The same for a color that lies on top of a table."""
    line = next((rule for rule in rules if rule.width > rule.height and max(abs(rule.middle[1] - box.y1), abs(rule.x0 - box.x0), abs(rule.x1 - box.x1)) < 16), None)
    return line and Box(line.x0, box.y0, line.x1, line.middle[1])


def starts_line(box, lines):
    return any(0 < line[0].left - box.x1 < 0.4 * DPI and line[0].top < box.middle[1] < line[0].top + line[0].height for line in lines)


def read_scans(folder, language, document, chosen, pool, at_once):
    """Like pages.read, but reads the words of pages that are pictures. `pool` does that for `at_once` pages while others are drawn."""
    pages, notes, waiting = [], {"pictures": [], "unsure": [], "fonts": set()}, deque()

    def finish():
        place, page, width, path, reading = waiting.popleft()
        words, sure, turned, picture = reading.result()
        if words:
            look = lambda parts, bangla: look_at(parts, "ben" if bangla else "eng", path)
            pages[place] = Scan(page, words, picture, page.width / width, turned, path.with_suffix(".hocr").read_text("utf-8"), look)
            if sure < UNSURE:
                notes["unsure"].append(page.index + 1)
        if not words or not pages[place].pieces:
            page.pieces, page.scanned, pages[place] = [], True, page
            notes["pictures"].append(page.index + 1)
        else:  # an open page keeps its pictures in memory, about 14 MB. `drawn` opens it again
            page.textpage.close()
            page.page.close()

    for step, number in enumerate(chosen):
        say(stage="reading", step=step - len(waiting), steps=len(chosen))
        page = Page(document, number)
        pages.append(page)
        typed = has_text(page, True)
        if typed and not wrong_letters(page):
            notes["fonts"].update(page.replaced)
            continue
        picture, path = draw(page, with_text=typed), folder / f"page{number}.pgm"
        waiting.append((step, page, picture.width, path, pool.submit(read, picture, path, LANGUAGES[language], "hocr")))
        if len(waiting) > at_once:
            finish()
    while waiting:
        say(stage="reading", step=len(chosen) - len(waiting), steps=len(chosen))
        finish()
    if not any(page.pieces for page in pages):
        raise Refused("nothing_read")
    return pages, notes

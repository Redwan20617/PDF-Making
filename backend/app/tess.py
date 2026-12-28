"""Reads the words on a page that's a picture, with Tesseract. ocr.py and scan.py use it.

We draw each page and Tesseract reads that picture, so it never opens a visitor's file. A browser can't start programs, so
there in_browser.py puts something else in the place of `tesseract` and `way_up`.
"""

import re
import subprocess
from itertools import pairwise
from typing import NamedTuple

import pypdfium2.raw as pdfium
from PIL import Image, ImageFilter, ImageMath, ImageOps, ImageStat

from .fonts import BIJOY
from .reader import TEXT, readable

LANGUAGES = {"both": "ben+eng", "bangla": "ben", "english": "eng"}
DPI = 200  # read as well as 300 in our tests, or better, and faster
MOST_PIXELS = 16_000_000  # of one page. An A3 page at 200 dpi has 8 million
PAGE_SECONDS = 60
BANGLA = re.compile("[\u0980-\u09ff]")
NUMBER = re.compile("[০-৯][০-৯.,:]*")
OTHER_NUMBER = re.compile("[0-9.,:]*[1-7][0-9.,:]*")  # without those that ৪, ৭ and ০ look like
ALIKE = str.maketrans("qbevwtsu¢©890", "৭৮৫৬৬৫১৬৫৩৪৭০")  # what Tesseract takes Bangla digits for
# How sure Tesseract is of the words on a page, out of 100. docs/TECHNICAL_ARCHITECTURE.md says how these were chosen.
NOTHING, UNSURE, SURE = 50, 80, 90


def wrong_letters(page):
    """Whether what a typed page stores isn't what it shows, such as Bangla in an old font."""
    return bool(page.pieces) and (not readable(page.pieces, page.lost) or any(BIJOY.search(font) for font in page.replaced))


def has_text(page, again):
    """Whether a page can be searched already. A scan can have a typed page number, which doesn't make it so."""
    if page.scanned:  # its text, if any, is what a scanner stored
        return bool(page.pieces) and not again
    is_scan = any(shape.kind == "image" and shape.box.width * shape.box.height > 0.6 * page.width * page.height for shape in page.shapes)
    return bool(page.pieces) and not (is_scan and (again or not readable(page.hidden)))


def draw(page, with_text):
    """The page in shades of gray. Text that's stored already isn't read a second time."""
    for thing, kind, *_ in page.everything:
        if kind == TEXT and not with_text:
            pdfium.FPDFPageObj_SetIsActive(thing, 0)
    scale = min(DPI / 72, (MOST_PIXELS / (page.width * page.height)) ** 0.5)
    return page.page.render(scale=scale, grayscale=True).to_pil().convert("L")


def even(picture):
    """Makes the paper white everywhere. Shadows, colored paper and gray scans can otherwise hide a whole page of text."""
    paper = picture.reduce(8).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(4)).resize(picture.size)
    return ImageMath.lambda_eval(lambda layers: layers["convert"](layers["min"](layers["picture"] * 255 / layers["max"](layers["paper"], 1), 255), "L"), picture=picture, paper=paper)


def straight(picture):
    """Turns a crooked page upright, and says how far, and whether its lines run up and down. Bangla that's tilted by two degrees is read badly."""
    small = ImageOps.invert(picture.reduce(max(1, round(max(picture.size) / 750))))
    wide, high = small.size
    if max(ImageStat.Stat(small.crop(edge)).mean[0] for edge in ((0, 0, wide, 3), (0, 0, 3, high), (0, high - 3, wide, high), (wide - 3, 0, wide, high))) > 100:
        small = ImageOps.crop(small, round(0.08 * min(wide, high)))  # the dark edge that a copier adds isn't as crooked as the text

    def stripes(angle):
        """How much rows differ from the next one: most when lines of text run along them. Columns too, for sideways pages."""
        turned = small.rotate(angle, Image.Resampling.BILINEAR)
        rows, columns = (sum((a - b) ** 2 for a, b in pairwise(turned.resize(size, Image.Resampling.BOX).tobytes())) for size in ((1, turned.height), (turned.width, 1)))
        return max(rows, columns), columns > rows

    tilt = max(range(-10, 11), key=stripes)
    for step in (0.5, 0.25, 0.1):
        tilt = max((tilt, tilt - step, tilt + step), key=stripes)
    return picture.rotate(tilt, Image.Resampling.BICUBIC, expand=True, fillcolor=255), tilt, stripes(tilt)[1]


class Word(NamedTuple):
    text: str
    sure: float  # out of 100
    line: tuple  # the numbers of its page, block, paragraph and line
    left: int
    top: int
    width: int
    height: int


def read(picture, path, languages, also="pdf"):
    """The words, how sure Tesseract is of them, how far the page was turned to read it, and the picture that it read. A
    PDF beside `path` says where they go, or what else `also` asks Tesseract for."""
    picture, tilt, sideways = straight(even(picture))
    best, wrong = ([], 0, 0, None), None
    try:
        picture.save(path)
        known = way_up(path)
        ways = (90, 270, 0, 180) if sideways else (0, 180, 90, 270)
        for step, turn in enumerate(ways if known is None else dict.fromkeys((known, *ways))):
            if turn % 180 == wrong:
                continue
            turned = picture.rotate(turn, expand=True)
            turned.save(path)
            words = look(path, languages, "3", also)
            on_side = known is None and on_their_side(words)
            if on_side or known is None and not words:
                wrong = turn % 180  # then the other way up can't be right either
            letters = sum(len(word.text) for word in words)
            sure = sum(word.sure * len(word.text) for word in words) / max(1, letters)
            if not on_side and sure >= max(NOTHING, best[1]) and (turn == 0 or letters > 10):  # a drawing on its side can look like a few letters
                best, made = (words, sure, tilt + turn, turned), path.with_suffix(f".{also}").read_bytes()
            if best[0] and (known is not None or best[1] >= UNSURE or step % 2):  # lines on their head can look like words too, but not this clearly
                break
        words, sure, turn, turned = best
        if words:
            path.with_suffix(f".{also}").write_bytes(made)
            return full_stops(look_again(turned, words, path)) if "+" in languages else words, sure, turn, turned
    except subprocess.TimeoutExpired:  # patterns that look like thousands of letters
        pass
    finally:
        path.unlink()
    return [], 0, 0, None


def on_their_side(words):
    """Whether most words are taller than wide. Tesseract reads those too, and is just as sure of them."""
    tall = [word.height > word.width for word in words if len(word.text) > 2]
    return 2 * sum(tall) > len(tall)


def way_up(path):
    """How far the page has to be turned to the left. None when there are too few words to tell."""
    found = re.search(r"Rotate: (\d+)", tesseract(path, "0").stdout)
    return found and -int(found[1]) % 360


def tesseract(path, way, *more):
    command = ["tesseract", path, path.with_suffix("") if more else "-", "--dpi", str(DPI), "--psm", way, *more]
    return subprocess.run(command, check=bool(more), capture_output=True, text=True, timeout=PAGE_SECONDS, env={"PATH": "/usr/bin:/bin", "OMP_THREAD_LIMIT": "1"})


def look(path, languages, way, *more):
    """The words in a picture. When `path` is a list of pictures, the first number of each word's line is that of its picture."""
    tesseract(path, way, "-l", languages, "-c", "textonly_pdf=1", "tsv", *more)
    rows = [line.split("\t") for line in path.with_suffix(".tsv").read_text("utf-8").splitlines()[1:]]
    return [Word(row[11], float(row[10]), tuple(map(int, row[1:5])), *map(int, row[6:10])) for row in rows if row[0] == "5" and row[11].strip()]


def look_at(parts, languages, path):
    """The words in each of these small pictures, which hold one line."""
    names, folder = path.with_suffix(".txt"), path.with_suffix("")
    folder.mkdir(exist_ok=True)
    for n, part in enumerate(parts):
        ImageOps.expand(part, 12, 255).save(folder / f"{n}.pgm")
    names.write_text("".join(f"{folder / str(n)}.pgm\n" for n in range(len(parts))))
    words = look(names, languages, "7")
    return [[word for word in words if word.line[0] == place] for place in range(1, len(parts) + 1)]


def look_again(picture, words, path):
    """With two languages, Tesseract takes some Bangla for English, such as "Biba" for ছুটির and "&" for ৫, but it's
    rarely sure then. So it reads those words again as Bangla. Of short numbers it's often sure and still wrong, such as 8
    for ৪. So where Bangla has Bangla numbers, everything that may be one is read again. A page without Bangla has the
    opposite problem, such as "06509" for DESCO."""
    words, texts = list(words), [word.text for word in words]
    bangla = sum(map(bool, map(BANGLA.search, texts)))
    english = 20 * bangla < len(texts)
    mostly = 2 * bangla > len(texts) and sum(map(bool, map(NUMBER.fullmatch, texts))) >= sum(map(bool, map(OTHER_NUMBER.fullmatch, texts)))
    doubted = [
        n
        for n, word in enumerate(words)
        if word.sure < UNSURE and re.search(r"\w\w" if english else "[A-Za-z&!]", word.text) or not english and "¢" in word.text or mostly and not NUMBER.fullmatch(word.text) and (NUMBER.fullmatch(word.text.translate(ALIKE)) or word.sure < SURE and not BANGLA.search(word.text) and re.search(r"\w", word.text))
    ]
    if not doubted:
        return words

    def number_alone(n):
        """Letters such as "be" are English in a line of English, but a number where they stand alone."""
        return bool(re.fullmatch("[a-z¢©]{2,3}", texts[n])) and not any(re.search("[A-Za-z]", text.translate(ALIKE)) for text, word in zip(texts, words) if word.line == words[n].line and word is not words[n])

    second = look_at([picture.crop((left - 3, top - 3, left + width + 3, top + height + 3)) for left, top, width, height in (words[n][3:] for n in doubted)], "eng" if english else "ben", path)
    for n, again in zip(doubted, second):
        text, sure = " ".join(word.text for word in again), min((word.sure for word in again), default=0)
        if english:
            if sure > words[n].sure and (re.search("[A-Za-z]", text) or text == words[n].text or sure > 85 and text and text in words[n].text):  # the lines of a table make "{12.50" of a number
                words[n] = words[n]._replace(text=text, sure=sure)
            continue
        if not BANGLA.search(text):
            text = ""
        if sure > max(60, words[n].sure) and text and not re.search("[0-9A-Za-z]", text):  # real English looks like 0 and 1 to it
            words[n] = words[n]._replace(text=text, sure=sure)
        elif mostly and sure > 70 and NUMBER.fullmatch(text):
            words[n] = words[n]._replace(text=text, sure=sure)
        elif (mostly or "¢" in words[n].text) and NUMBER.fullmatch(first := words[n].text.translate(ALIKE)) and (BANGLA.search(words[n].text) or words[n].text in "q©¢0" or digits(first) == digits(text) or number_alone(n)):
            words[n] = words[n]._replace(text=first)
    return words


def digits(text):
    return re.sub("[.,:]", "", text.translate(ALIKE))


def full_stops(words):
    """A stroke on its own is a full stop in Bangla."""
    bangla = [bool(BANGLA.search(word.text)) for word in words]
    mostly = 2 * sum(bangla) > len(words)
    return [word._replace(text="।") if word.text == "|" and (mostly or before) else word for before, word in zip([False, *bangla], words)]

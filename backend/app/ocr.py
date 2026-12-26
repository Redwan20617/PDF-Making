"""Puts text on scans, so that they can be searched and copied. See worker.py for how it's started.

We draw each page and Tesseract reads that picture, so it never opens a visitor's file. Its answer is a page that holds
only invisible words. That goes over the original page, which otherwise stays as it was.
"""

import math
import re
import subprocess
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from itertools import groupby, pairwise
from typing import NamedTuple

import pikepdf
import pypdfium2
import pypdfium2.raw as pdfium
from PIL import Image, ImageFilter, ImageMath, ImageOps, ImageStat
from pikepdf import Matrix, Name, Operator, String

from .compress import open_pdf
from .fonts import BIJOY
from .reader import TEXT, Page, open_document, readable
from .worker import Refused, choose, main, say

LANGUAGES = {"both": "ben+eng", "bangla": "ben", "english": "eng"}
DPI = 200  # read as well as 300 in our tests, or better, and faster
MOST_PIXELS = 16_000_000  # of one page. An A3 page at 200 dpi has 8 million
PAGE_SECONDS = 60
AT_ONCE = 2  # pages
BANGLA = re.compile("[\u0980-\u09ff]")
LISTED = re.compile(r"([\d০-৯]{1,3}|[A-Za-z])[.)।:]$|[•▪*–-]$")  # how an item of a list starts
NUMBER = re.compile("[০-৯][০-৯.,:]*")
OTHER_NUMBER = re.compile("[0-9.,:]*[1-7][0-9.,:]*")  # without those that ৪, ৭ and ০ look like
ALIKE = str.maketrans("qbevwtsu¢©890", "৭৮৫৬৬৫১৬৫৩৪৭০")  # what Tesseract takes Bangla digits for
SHOW = ("Tj", "TJ", "'", '"')  # what a PDF writes letters with
# How sure Tesseract is of the words on a page, out of 100. docs/TECHNICAL_ARCHITECTURE.md says how these were chosen.
NOTHING, UNSURE, SURE = 50, 80, 90


def ocr(source, output, options, max_pages):
    notes = {"kept": [], "empty": [], "unsure": [], "wrong": []}  # page numbers, counted from 1
    texts, waiting = {}, deque()

    def finish():
        number, page, wrong, width, path, reading = waiting.popleft()
        words, sure, turned, _ = reading.result()
        if not words:
            notes["empty"].append(number + 1)
            return
        if sure < UNSURE:
            notes["unsure"].append(number + 1)
        if wrong:
            notes["wrong"].append(number + 1)
        texts[number] = plain(words)
        remove_hidden_text(pdf, pdf.pages[number])
        put_over(pdf, pdf.pages[number], page, path.with_suffix(".pdf"), words, page.width / width * DPI / 72, turned)

    with open_pdf(source) as pdf, ThreadPoolExecutor(AT_ONCE) as pool:
        chosen = choose(options["pages"], len(pdf.pages))
        if len(chosen) > max_pages:
            raise Refused("too_many_to_read")
        try:
            document = open_document(source)
            for step, number in enumerate(chosen):
                say(stage="reading", step=step - len(waiting), steps=len(chosen))
                page = Page(document, number)
                wrong = wrong_letters(page)
                if not wrong and has_text(page, options["again"]):
                    notes["kept"].append(number + 1)
                    continue
                picture, path = draw(page, with_text=wrong), source.with_name(f"page{number}.pgm")
                waiting.append((number, page, wrong, picture.width, path, pool.submit(read, picture, path, LANGUAGES[options["language"]])))
                if len(waiting) > AT_ONCE:
                    finish()
            while waiting:
                say(stage="reading", step=len(chosen) - len(waiting), steps=len(chosen))
                finish()
        except pypdfium2.PdfiumError:
            raise Refused("file_damaged") from None
        if not texts:
            raise Refused("nothing_read" if notes["empty"] else "has_text")
        say(stage="writing")
        pdf.save(output, compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)

    say(stage="checking")
    made = open_document(output)
    if not all(made[number].get_textpage().count_chars() for number in texts):
        raise ValueError("The words aren't in the new file")
    output.with_name("text.txt").write_text("\f".join(texts.values()) + "\n", "utf-8")
    return notes | {"size": output.stat().st_size, "read": [number + 1 for number in texts]}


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
    for thing, kind in page.everything:
        if kind == TEXT and not with_text:
            pdfium.FPDFPageObj_SetIsActive(thing, 0)
    scale = min(DPI / 72, (MOST_PIXELS / (page.width * page.height)) ** 0.5)
    return page.page.render(scale=scale, grayscale=True).to_pil().convert("L")


def even(picture):
    """Makes the paper white everywhere. Shadows, colored paper and gray scans can otherwise hide a whole page of text."""
    paper = picture.reduce(8).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(4)).resize(picture.size)
    return ImageMath.lambda_eval(lambda layers: layers["convert"](layers["min"](layers["picture"] * 255 / layers["max"](layers["paper"], 1), 255), "L"), picture=picture, paper=paper)


def straight(picture):
    """Turns a crooked page upright, and says how far. Bangla that's tilted by two degrees is read badly."""
    small = ImageOps.invert(picture.reduce(max(1, round(max(picture.size) / 750))))
    wide, high = small.size
    if max(ImageStat.Stat(small.crop(edge)).mean[0] for edge in ((0, 0, wide, 3), (0, 0, 3, high), (0, high - 3, wide, high), (wide - 3, 0, wide, high))) > 100:
        small = ImageOps.crop(small, round(0.08 * min(wide, high)))  # the dark edge that a copier adds isn't as crooked as the text

    def stripes(angle):
        """How much rows differ from the next one: most when lines of text run along them. Columns too, for sideways pages."""
        turned = small.rotate(angle, Image.Resampling.BILINEAR)
        rows = (turned.resize(size, Image.Resampling.BOX).tobytes() for size in ((1, turned.height), (turned.width, 1)))
        return max(sum((a - b) ** 2 for a, b in zip(row, row[1:])) for row in rows)

    tilt = max(range(-10, 11), key=stripes)
    for step in (0.5, 0.25, 0.1):
        tilt = max((tilt, tilt - step, tilt + step), key=stripes)
    return picture.rotate(tilt, Image.Resampling.BICUBIC, expand=True, fillcolor=255), tilt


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
    picture, tilt = straight(even(picture))
    try:
        picture.save(path)
        found = re.search(r"Rotate: (\d+)", tesseract(path, "0").stdout)  # nothing when there are few words. Then we try each way
        for turn in dict.fromkeys((-int(found[1]) % 360 if found else 0, 0, 90, 270, 180)):
            turned = picture.rotate(turn, expand=True)
            turned.save(path)
            words = look(path, languages, "3", also)
            letters = sum(len(word.text) for word in words)
            sure = sum(word.sure * len(word.text) for word in words) / max(1, letters)
            if sure >= NOTHING and (turn == 0 or letters > 10):  # a drawing on its side can look like a few letters
                return full_stops(look_again(turned, words, path)) if "+" in languages else words, sure, tilt + turn, turned
    except subprocess.TimeoutExpired:  # patterns that look like thousands of letters
        pass
    finally:
        path.unlink()
    return [], 0, 0, None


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


def plain(words):
    """The words as text, with the lines of a paragraph joined. Where they lie decides that, because Tesseract often ends
    a paragraph in the middle of a sentence."""
    lines, edges = [], {}
    for (*_, block, _, _), line in groupby(words, lambda word: word.line):
        line = list(line)
        right = max(word.left + word.width for word in line)
        edges[block] = max(edges.get(block, 0), right)
        lines.append((block, line, min(word.left for word in line), right, sum(2 * word.top + word.height for word in line) / 2 / len(line), max(word.height for word in line)))
    steps = sorted(after[4] - before[4] for before, after in pairwise(lines) if after[4] > before[4] + before[5] / 2)
    usual = steps[len(steps) // 10] if steps else 0  # from a line to the next one of its paragraph

    text = ""
    for (block, line, left, right, middle, height), after in zip(lines, [*lines[1:], None]):
        text += " ".join(word.text for word in line)
        if not after:
            break
        next_block, following, next_left, _, next_middle, _ = after
        starts = LISTED.match(line[0].text)
        if not height / 2 < next_middle - middle < 1.22 * usual:  # a gap, or the top of another column
            text += "\n\n"
        elif (
            right + 0.3 * height + following[0].width < max(edges[block], edges[next_block])  # the next word had room, so the line was meant to end
            or right - left < 12 * height  # an address, a list of names
            or next_left > left + height and not starts
            or LISTED.match(following[0].text)
            or any(b.left - a.left - a.width > 2 * height for a, b in pairwise(line))  # columns of a table
        ):
            text += "\n"
        else:
            text = text[:-1] if re.search("[a-z]-$", text) and following[0].text[0].islower() else text + " "
    return text.replace(" ।", "।")


def remove_hidden_text(pdf, owner, mode=0, depth=0):
    """Takes away the invisible words of a page or drawing, which the new ones replace."""
    kept, modes, resources = [], [], owner.get("/Resources", {}) if depth else owner.resources
    count = 0
    for instruction in pikepdf.parse_content_stream(owner):
        count += 1
        operands, operator = instruction.operands, str(instruction.operator)
        if operator == "q":
            modes.append(mode)
        elif operator == "Q" and modes:
            mode = modes.pop()
        elif operator == "Tr" and operands:
            mode = int(operands[0])
        elif operator in SHOW and mode == 3:
            continue
        elif operator == "Do" and operands and depth < 8:
            drawing = resources.get("/XObject", {}).get(operands[0])
            if drawing is not None and drawing.get("/Subtype") == Name.Form:
                remove_hidden_text(pdf, drawing, mode, depth + 1)
        kept.append(instruction)
    if len(kept) == count:
        return
    content = pikepdf.unparse_content_stream(kept)
    if depth:
        owner.write(content)
    else:
        owner.Contents = pdf.make_stream(content)


def put_over(pdf, target, page, path, words, scale, turned):
    """Adds the invisible words that Tesseract placed on its own page. They go first, where nothing on the page can move
    them. On a crooked page each word goes where it shows but stands upright, because programs that copy text mix up
    the order of crooked words."""
    left, bottom, right, top = page.page.get_bbox()
    on_page = Matrix(*{0: (1, 0, 0, 1, left, bottom), 90: (0, 1, -1, 0, right, bottom), 180: (-1, 0, 0, -1, right, top), 270: (0, -1, 1, 0, left, top)}[page.turn])
    with pikepdf.open(path) as made:
        placed = made.pages[0]
        _, _, width, height = map(float, placed.MediaBox)

        def back(angle):
            """From the picture that Tesseract saw, which was turned around its middle, to the page."""
            across, up = scale * math.cos(math.radians(angle)), scale * math.sin(math.radians(angle))
            return Matrix(1, 0, 0, 1, -width / 2, -height / 2) @ Matrix(across, -up, up, across, page.width / 2, page.height / 2) @ on_page

        near = round(turned / 90) * 90
        place, upright, crooked = back(turned), back(near), abs(turned - near) > 0.2
        font = target.add_resource(pdf.copy_foreign(next(iter(placed.resources.Font.values()))), Name.Font)
        at, squeeze, words, line, content = Matrix(), 100.0, iter(words), None, []
        for instruction in pikepdf.parse_content_stream(placed, "BT ET Tr Tf Tz Tm Td TJ"):
            operands, operator = list(instruction.operands), str(instruction.operator)
            if operator == "Tm":
                at = Matrix(*map(float, operands))
            elif operator == "Td":
                at = Matrix(1, 0, 0, 1, *map(float, operands)) @ at
            elif operator == "Tz":
                squeeze = float(operands[0])
            elif operator == "TJ":
                *shape, x, y = (round(value, 4) for value in (at @ upright).shorthand[:4] + (at @ place).shorthand[4:])
                before = after = bytes(operands[0][0])
                if before.decode("utf-16-be", "replace").strip():
                    word = next(words)
                    after = f"{word.text} ".encode("utf-16-be")  # look_again may have changed it
                    if crooked and word.line != line:  # Chrome takes the end of a crooked line and the start of the next for one line, unless something lies between
                        content += [([*shape, x + 99, y + 99], Operator("Tm")), ([[String(b"\0 ")]], Operator("TJ"))]
                    line = word.line
                content += [([squeeze * len(before) / len(after)], Operator("Tz")), ([*shape, x, y], Operator("Tm")), ([[String(after)]], Operator("TJ"))]
            else:
                content.append(([font, operands[1]] if operator == "Tf" else operands, Operator(operator)))
        target.contents_add(b"q\n" + pikepdf.unparse_content_stream(content) + b"\nQ\n", prepend=True)


if __name__ == "__main__":
    main(ocr)

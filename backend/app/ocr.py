"""Puts text on scans, so that they can be searched and copied. See worker.py for how it's started.

tess.py reads them. Tesseract's answer is a page that holds only invisible words. That goes over the original page,
which otherwise stays as it was.
"""

import math
import re
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from itertools import groupby, pairwise

import pikepdf
import pypdfium2
from pikepdf import Matrix, Name, Operator, String

from .compress import open_pdf
from .reader import Page, open_document
from .tess import DPI, LANGUAGES, UNSURE, draw, has_text, read, wrong_letters
from .worker import Refused, choose, main, say

AT_ONCE = 2  # pages
LISTED = re.compile(r"([\d০-৯]{1,3}|[A-Za-z])[.)।:]$|[•▪*–-]$")  # how an item of a list starts
SHOW = ("Tj", "TJ", "'", '"')  # what a PDF writes letters with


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

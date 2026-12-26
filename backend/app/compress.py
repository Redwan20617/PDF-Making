"""Makes a PDF smaller. Runs in a process of its own, started by jobs.py: `python -m app.compress` with the input,
the output, the options as JSON, and the limits.

Pictures are scaled down to the detail their size on the page needs and saved again as JPG. Everything is edited in
place, so text, links, bookmarks and form fields stay. A picture is left alone when it can't be handled with
certainty or wouldn't get smaller.

Progress and the result are printed as one line of JSON each.
"""

import io
import json
import math
import sys
import time
import zlib
from pathlib import Path

import pikepdf
import pypdfium2
from PIL import Image, ImageChops
from pikepdf import Name, PdfImage

from .sandbox import restrict

Image.MAX_IMAGE_PIXELS = 150_000_000
pikepdf.settings.set_flate_compression_level(9)

LEVELS = {"light": (220, 88), "balanced": (150, 75), "strong": (96, 50)}  # (pixels per inch, JPG quality)
# For a chosen size: from gentlest to strongest. None leaves pictures alone.
LADDER = [None, (300, 90), (220, 85), (180, 80), (150, 72), (125, 65), (100, 55), (85, 45), (72, 35)]

COMPONENTS = {"/DeviceGray": 1, "/CalGray": 1, "/DeviceRGB": 3, "/CalRGB": 3, "/DeviceCMYK": 4}
MODES = {1: "L", 3: "RGB", 4: "CMYK"}


class Refused(Exception):
    """The file can't be used. The message is a code for the API."""


def say(**line):
    print(json.dumps(line), flush=True)


def open_pdf(path):
    try:
        pdf = pikepdf.open(path)
    except pikepdf.PasswordError:
        raise Refused("password_required") from None
    except pikepdf.PdfError:
        raise Refused("file_damaged") from None
    if pdf.is_encrypted:
        raise Refused("password_required")
    if not len(pdf.pages):
        raise Refused("file_damaged")
    return pdf


def pictures_on(pdf):
    """Finds each picture's largest size on any page, in inches, and the first page that shows it."""
    found = {}  # object number -> [picture, width, height, page]
    left = 200_000  # drawings can contain drawings, so a small file could otherwise keep us busy for years

    def visit(owner, resources, matrix, page, depth):
        nonlocal left
        drawings = resources.get("/XObject", {}) if resources is not None else {}
        if not len(drawings):
            return
        stack = []
        for operands, operator in pikepdf.parse_content_stream(owner, "q Q cm Do"):
            left -= 1
            if left < 0:
                return
            operator = str(operator)
            if operator == "q":
                stack.append(matrix)
            elif operator == "Q":
                matrix = stack.pop() if stack else matrix
            elif operator == "cm":
                matrix = pikepdf.Matrix(*map(float, operands)) @ matrix
            elif operands and (drawing := drawings.get(operands[0])) is not None:
                kind = drawing.get("/Subtype")
                if kind == Name.Image:
                    size = math.hypot(matrix.a, matrix.b) / 72, math.hypot(matrix.c, matrix.d) / 72
                    note(drawing, size, page)
                    if isinstance(mask := drawing.get("/SMask"), pikepdf.Stream):
                        note(mask, size, page)
                elif kind == Name.Form and depth < 12:
                    inner = pikepdf.Matrix(*map(float, drawing.get("/Matrix", [1, 0, 0, 1, 0, 0]))) @ matrix
                    visit(drawing, drawing.get("/Resources", resources), inner, page, depth + 1)

    def note(picture, size, page):
        entry = found.setdefault(picture.objgen, [picture, *size, page])
        entry[1], entry[2] = max(entry[1], size[0]), max(entry[2], size[1])

    for index, page in enumerate(pdf.pages):
        try:
            unit = float(page.obj.get("/UserUnit", 1))
            visit(page, page.resources, pikepdf.Matrix(unit, 0, 0, unit, 0, 0), index, 0)
        except (pikepdf.PdfError, ValueError, TypeError, AttributeError):
            continue  # unreadable drawing instructions: leave this page's pictures alone
    return found


def components(space):
    if isinstance(space, pikepdf.Array) and len(space):
        if space[0] == Name.ICCBased:
            return int(space[1].get("/N", 0))
        space = space[0]
    return COMPONENTS.get(str(space))


def shrink(picture, width, height, dpi, quality, is_mask):
    """Replaces one picture with a smaller version. Returns True if it did."""
    old = len(picture.read_raw_bytes())
    bits = picture.get("/BitsPerComponent")
    is_jpx = picture.get("/Filter") == Name.JPXDecode
    if old < 2048 or picture.get("/ImageMask") or (bits != 8 and not is_jpx):
        return False
    if isinstance(picture.get("/Mask"), pikepdf.Array) or picture.get("/SMaskInData") or "/Matte" in picture:
        return False  # these depend on exact colors or an exact size
    if isinstance(mask := picture.get("/SMask"), pikepdf.Stream) and "/Matte" in mask:
        return False
    if "/ColorTransform" in str(picture.get("/DecodeParms", "")):
        return False

    w, h = int(picture.Width), int(picture.Height)
    scale = min(1, max(width * dpi / w, height * dpi / h))
    if scale > 0.85:
        scale = 1  # not worth softening the picture
    if is_mask and scale == 1:
        return False

    space = picture.get("/ColorSpace")
    count = components(space)
    if count is None and not (is_jpx and space is None):
        return False
    image = PdfImage(picture).as_pil_image(apply_decode_array=False, apply_mask=False)  # the stored values, so /Decode still applies
    if image.size != (w, h) or image.mode not in ({MODES[count]} if count in MODES else {"L", "RGB"}):
        return False
    if scale < 1:
        image = image.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS, reducing_gap=3)

    if is_mask:  # soft edges. JPG would leave a halo around them
        data = zlib.compress(image.tobytes(), 9)
        if len(data) > old * 0.9:
            return False
        picture.write(data, filter=Name.FlateDecode)
    else:
        saved = io.BytesIO()
        image.save(saved, "JPEG", quality=quality, optimize=True, subsampling=0 if quality >= 85 else 2)
        data = saved.getvalue()
        if len(data) > old * 0.9:
            return False
        if image.mode == "CMYK" and "/DCTDecode" not in str(picture.get("/Filter", "")):
            low_high = list(picture.get("/Decode", [0, 1] * 4))
            picture.Decode = pikepdf.Array([low_high[i ^ 1] for i in range(8)])  # Pillow writes CMYK inverted, as Adobe does
        picture.write(data, filter=Name.DCTDecode)
        if space is None:
            picture.ColorSpace = Name.DeviceGray if image.mode == "L" else Name.DeviceRGB
        picture.BitsPerComponent = 8
    picture.Width, picture.Height = image.size
    return True


def attempt(source, output, setting, progress):
    """Writes one compressed version. Returns its size and the page with the largest changed picture."""
    changed = []
    with open_pdf(source) as pdf:
        if setting:
            pictures = list(pictures_on(pdf).values())
            masks = {mask.objgen for picture, *_ in pictures if isinstance(mask := picture.get("/SMask"), pikepdf.Stream)}
            for index, (picture, width, height, page) in enumerate(pictures):
                progress(index, len(pictures))
                try:
                    if shrink(picture, width, height, *setting, picture.objgen in masks):
                        changed.append((width * height, -page))
                except Exception:  # damaged, unusual or too large for our memory: it stays as it is
                    continue
        for page in pdf.pages:
            for key in ("/PieceInfo", "/Thumb"):  # an editor's private data, and old previews
                if key in page.obj:
                    del page.obj[key]
        progress(None, None)
        pdf.save(output, compress_streams=True, recompress_flate=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)
    return output.stat().st_size, -max(changed)[1] if changed else None


def looks_the_same(source, output):
    """Draws pages from both files and compares them, so a color mistake can never reach a visitor."""
    before, after = pypdfium2.PdfDocument(source), pypdfium2.PdfDocument(output)
    if len(before) != len(after):
        return False
    count = min(len(before), 24)
    stop = time.monotonic() + 30
    for index in sorted({round(i * (len(before) - 1) / max(1, count - 1)) for i in range(count)}):
        if time.monotonic() > stop:
            break
        small = []
        for document in (before, after):
            try:
                page = document[index]
                small.append(page.render(scale=500 / max(*page.get_size(), 1)).to_pil().convert("RGB").resize((40, 40), Image.Resampling.BOX))
            except pypdfium2.PdfiumError:
                small.append(None)
        if None in small:
            if small[0] is not None:
                return False
            continue  # the original page can't be drawn either
        if max(high for _, high in ImageChops.difference(*small).getextrema()) > 40:
            return False
    return True


def compress(source, output, options, max_pages):
    with open_pdf(source) as pdf:
        if len(pdf.pages) > max_pages:
            raise Refused("too_many_pages")
    tries = 0

    def run(setting):
        nonlocal tries
        tries += 1
        return attempt(source, output, setting, lambda step, steps: say(stage="pictures" if steps else "writing", step=step, steps=steps, attempt=tries))

    target = options.get("target")
    if target:
        written = best = len(LADDER) - 1
        size, page = run(LADDER[best])
        gentlest = 0
        while size <= target and gentlest < best:  # look for the gentlest setting that still fits
            written = (gentlest + best) // 2
            tried, first = run(LADDER[written])
            if tried <= target:
                best, size, page = written, tried, first
            else:
                gentlest = written + 1
        if written != best:
            run(LADDER[best])
    else:
        size, page = run(LEVELS.get(options.get("level")) or (options["dpi"], options["quality"]))

    say(stage="checking")
    if not looks_the_same(source, output):
        size, page = run(None)  # something unusual in this file: only tidy it, and leave its pictures alone
        if not looks_the_same(source, output):
            raise Refused("failed")
    say(result={"original": source.stat().st_size, "size": size, "page": page, "reached": None if not target else size <= target})


if __name__ == "__main__":
    source, output, options, *limits = sys.argv[1:]
    memory_mb, seconds, output_mb, max_pages = map(int, limits)
    restrict(memory_mb, seconds, output_mb)
    try:
        compress(Path(source), Path(output), json.loads(options), max_pages)
    except Refused as error:
        say(error=str(error))
    except MemoryError:
        say(error="too_complex")
    except Exception as error:  # the message could quote the document, so only its type is passed on
        say(error="failed", type=type(error).__name__)

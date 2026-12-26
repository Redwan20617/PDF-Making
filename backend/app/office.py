"""Turns a Word, Excel or PowerPoint file into a PDF with LibreOffice. See worker.py for how it's started.

LibreOffice is far larger than our other libraries, and Office files can point at other files and websites. So it gets
no macros, no links to follow, no network and no other files (sandbox.py).
"""

import io
import re
import resource
import subprocess
import zipfile
from pathlib import Path

import pikepdf
import pypdfium2
from PIL import Image

from .sandbox import ran_short, watch_memory
from .worker import Refused, main, say

LIBREOFFICE = "/usr/lib/libreoffice/program/soffice.bin"
OLD_FORMAT = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"  # .doc, .xls and .ppt, and also newer files with a password
MOST_UNPACKED = 500 * 1024**2
PICTURE_SHARE = 0.4  # of the memory for one job. LibreOffice itself and the text need the rest

# For each tool: the type inside a new file and the parts inside an old one, then what LibreOffice calls them.
KINDS = {
    "word-to-pdf": (b"wordprocessingml.document.main+xml", ["WordDocument"], "MS Word 2007 XML", "MS Word 97", "writer"),
    "excel-to-pdf": (b"spreadsheetml.sheet.main+xml", ["Workbook", "Book"], "Calc MS Excel 2007 XML", "MS Excel 97", "calc"),
    "powerpoint-to-pdf": (b"presentationml.presentation.main+xml", ["PowerPoint Document"], "Impress MS PowerPoint 2007 XML", "MS PowerPoint 97", "impress"),
}

# LibreOffice's own formats: the name of the format, then the end of the file's name.
OWN = {"writer": ("writer8", "odt"), "calc": ("calc8", "ods"), "impress": ("impress8", "odp")}

# Not DisableActiveContent: it also removes charts. GraphicManager: pictures go to disk as soon as they aren't in use. By
# default they first stay in memory for 10 seconds, which is longer than most conversions take.
SETTINGS = """<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting">
<prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop>
<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>
<prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop>
</item>
<item oor:path="/org.openoffice.Office.Common/Cache/GraphicManager">
<prop oor:name="GraphicMemoryLimit" oor:op="fuse"><value>1000000</value></prop>
<prop oor:name="GraphicAllowedIdleTime" oor:op="fuse"><value>-1</value></prop>
</item>
</oor:items>"""

# Fonts that take exactly as much room as the Microsoft ones they stand in for.
SAME_SIZE = {"calibri", "cambria", "arial", "helvetica", "times new roman", "times", "courier new", "courier"}


def import_filter(source, kind):
    """Checks that the file is what the tool expects, and says how LibreOffice should read it."""
    main_part, old_parts, new, old, _ = KINDS[kind]
    data = source.read_bytes()
    if data.startswith(OLD_FORMAT):
        if "EncryptedPackage".encode("utf-16le") in data:
            raise Refused("document_locked")
        if any(part.encode("utf-16le") in data for part in old_parts):
            return old
        raise Refused("unsupported_file")
    try:
        with zipfile.ZipFile(source) as package:
            if sum(part.file_size for part in package.infolist()) > MOST_UNPACKED:
                raise Refused("too_complex")
            if main_part not in package.read("[Content_Types].xml"):
                raise Refused("unsupported_file")
            if package.testzip():  # reads every part, so none can be larger than it says
                raise Refused("document_damaged")
    except KeyError:
        raise Refused("unsupported_file") from None
    except (zipfile.BadZipFile, EOFError, NotImplementedError, RuntimeError, OSError):
        raise Refused("document_damaged") from None
    return new


def convert(source, read_as, write_as, ending, seconds=None):
    """Runs LibreOffice in the job's own folder and returns the new file. `seconds`: when to give up."""
    folder = source.parent
    settings = folder / "profile" / "user" / "registrymodifications.xcu"
    if not settings.exists():
        settings.parent.mkdir(parents=True)
        settings.write_text(SETTINGS)
    command = [
        LIBREOFFICE, f"-env:UserInstallation=file://{folder}/profile", "--headless", "--norestore", "--nolockcheck", "--nodefault",
        f"--infilter={read_as}", "--convert-to", f"{ending}:{write_as}", "--outdir", folder / "converted", source,
    ]  # fmt: skip
    environment = {"PATH": "/usr/bin", "HOME": folder, "TMPDIR": folder, "LANG": "C.UTF-8", "FONTCONFIG_FILE": Path(__file__).parent / "fonts.conf"}
    environment["LD_PRELOAD"] = "libmemusage.so"  # part of Linux's C library: at the end it prints how often no memory could be had
    for _ in range(2):
        ran = subprocess.run(command, cwd=folder, env=environment, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=seconds)
        if ran.returncode != 81:  # it asks to be started again after it has made its profile
            break
    result = folder / "converted" / f"{source.stem}.{ending}"
    refused = re.findall(rb"alloc\|.*?(\d+)\x1b\[00;00m", ran.stderr)  # for malloc, realloc and calloc. `ran_short` can't see a large request
    short = ran_short() or refused != [b"0"] * 3  # then pictures can be missing from the result, and it still answers 0
    if short or not result.exists():  # it also answers 0 when it couldn't read the file
        raise Refused("too_complex" if short or ran.returncode else "document_damaged")
    return result


def rewrite(package, output, change):
    """Copies a file that is really a ZIP, with each part as `change` returns it."""
    with zipfile.ZipFile(package) as before, zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as after:
        for part in before.infolist():
            after.writestr(part, change(part.filename, before.read(part)))


def fit_columns(sheets, output):
    """Shrinks each sheet so that all its columns fit on the width of the page. `sheets` is in LibreOffice's own format."""

    def change(name, data):
        if name != "styles.xml":
            return data
        data = re.sub(rb' style:scale-to(-pages|-X|-Y)?="[^"]*"', b"", data)
        return data.replace(b"<style:page-layout-properties", b'<style:page-layout-properties style:scale-to-X="1" style:scale-to-Y="0"')

    rewrite(sheets, output, change)


def room(image):
    """The memory a picture takes in LibreOffice, in bytes. Measured, with some to spare."""
    if image.has_transparency_data or image.format == "TIFF":  # it opens every TIFF as if it had transparency
        return image.width * image.height * 5
    return image.width * image.height * (1.5 if image.mode in ("1", "L") or image.mode.startswith("I;16") else 3)


def shrink_pictures(source, most):
    """LibreOffice keeps most pictures open, and leaves out those that don't fit in memory without saying so. This makes the
    largest ones smaller until all of them together take at most `most` bytes. Returns whether it had to. `source` is in a new
    format or in LibreOffice's own, whose pictures are separate parts."""
    Image.MAX_IMAGE_PIXELS = None  # the memory limit stops a picture that is too large
    # One picture can need room for copies of itself, when it's cropped or turned. And a quarter is the tenth of all memory that
    # `ran_short` can't see: if LibreOffice has no room for a larger one, nobody notices.
    left, largest = most, most / 4
    sizes = {}
    with zipfile.ZipFile(source) as package:
        for part in package.infolist():
            name = part.filename
            if re.match(r"(word|ppt|xl)/media/|Pictures/", name):
                try:
                    with package.open(name) as data, Image.open(data) as image:
                        if image.format in ("JPEG", "MPO", "PNG", "BMP", "GIF", "TIFF", "WEBP"):
                            sizes[name] = room(image)
                except (OSError, ValueError, SyntaxError):
                    pass  # damaged: LibreOffice decides what to do with it
                if name not in sizes and part.file_size > largest:  # a drawing with a large picture inside
                    raise Refused("too_complex")
    for index, size in enumerate(sorted(sizes.values())):  # small ones stay as they are, the rest share what's left
        each = min(largest, left / (len(sizes) - index))
        if size > each:
            break
        left -= size
    else:
        return False

    def change(name, data):
        try:
            return smaller(data, each) if sizes.get(name, 0) > each else data
        except (OSError, ValueError, SyntaxError):  # damaged further on
            if sizes[name] > largest:  # or of a rare kind, or LibreOffice had no room for it and put only its start in its copy
                raise Refused("too_complex") from None
            return data

    lighter = source.with_name("lighter")
    rewrite(source, lighter, change)
    lighter.replace(source)
    return True


def smaller(data, most):
    """The picture with fewer pixels, so that it takes at most `most` bytes. It keeps its kind and its size on paper."""
    with Image.open(io.BytesIO(data)) as image:
        scale = (most / room(image)) ** 0.5
        size = [max(1, int(side * scale)) for side in image.size]
        kind = "JPEG" if image.format == "MPO" else image.format  # a phone's photo with a second one inside
        dpi = [(per_inch or 96) * scale for per_inch in image.info.get("dpi", (96, 96))]
        profile = image.info.get("icc_profile")
        image.draft(None, size)
        if image.mode.startswith("I;16"):  # 16 bits for each shade. The PDF gets 8 in any case
            if image.has_transparency_data:
                raise ValueError("Pillow makes this white")
            image = image.convert("I").point(lambda shade: shade / 256).convert("L")
        if image.has_transparency_data:
            image = image.convert("RGBA")
        elif image.mode in ("1", "P"):  # these can't hold the shades between their colors
            image = image.convert("L" if image.mode == "1" else "RGB")
        # The usual compression of a scan can only hold black and white
        options = {"quality": 90} if kind in ("JPEG", "WEBP") else {"compression": "tiff_lzw"} if kind == "TIFF" else {}
        output = io.BytesIO()
        image.resize(size, Image.Resampling.LANCZOS, reducing_gap=3).save(output, kind, dpi=dpi, icc_profile=profile, **options)
        return output.getvalue()


def replaced_fonts(source, result):
    """The fonts this document names that the PDF had to do without. Only new formats can be checked."""
    if not zipfile.is_zipfile(source):
        return []
    with zipfile.ZipFile(source) as package:

        def read(pattern):
            parts = [part for part in package.infolist() if re.fullmatch(pattern, part.filename) and part.file_size < 50 * 1024**2]
            return "".join(package.read(part).decode("utf-8", "replace") for part in parts)

        text = read(r"word/(document|header|footer|footnotes|endnotes)\d*\.xml")
        for style in re.findall(r"<w:docDefaults>.*?</w:docDefaults>|<w:style .*?</w:style>", read(r"word/styles\.xml"), re.S):
            name = re.search(r'w:styleId="([^"]*)"', style)
            if not name or 'w:default="1"' in style or f'Style w:val="{name[1]}"' in text:
                text += style
        named = re.findall(r'<w:rFonts[^>]*?w:ascii="([^"]+)"', text)
        if re.search(r"[\u0590-\u0dff]", text):  # Word keeps a second font for Bangla, Hindi and Arabic
            named += re.findall(r'<w:rFonts[^>]*?w:cs="([^"]+)"', text)
        text += read(r"ppt/slides/slide\d+\.xml")
        named += re.findall(r'<a:latin typeface="([^"+][^"]*)"', text) + re.findall(r'<(?:rFont|name) val="([^"]+)"', read(r"xl/styles\.xml"))
        theme = read(r"(word|ppt)/theme/theme1\.xml")
        for kind, used in (("minor", 'asciiTheme="minor' in text or "<p:sld" in text), ("major", 'asciiTheme="major' in text or 'type="title"' in text)):
            if used and (font := re.search(rf'<a:{kind}Font>\s*<a:latin typeface="([^"+][^"]*)"', theme)):
                named.append(font[1])
    ours = subprocess.run(["/usr/bin/fc-list", ":", "family"], capture_output=True, text=True).stdout.lower()
    ours = {name.strip() for name in re.split(r"[,\n]", ours)} | SAME_SIZE
    with pikepdf.open(result) as pdf:  # a document can bring its own fonts
        inside = " ".join(str(item.BaseFont) for item in pdf.objects if isinstance(item, pikepdf.Dictionary) and "/BaseFont" in item).lower()
    return sorted({name for name in named if name.lower() not in ours and name.lower().replace(" ", "") not in inside})[:10]


def to_pdf(source, output, options, max_pages):
    kind = options["kind"]
    read_as, program = import_filter(source, kind), KINDS[kind][-1]
    say(stage="converting")
    most, fit, new = PICTURE_SHARE * resource.getrlimit(resource.RLIMIT_AS)[0], options.get("fit"), zipfile.is_zipfile(source)
    shrunk, chosen = new and shrink_pictures(source, most), source
    if fit or not new:
        own, ending = OWN[program]
        copy = convert(source, read_as, own, ending).replace(source.with_name(f"copy.{ending}"))
        shrunk = shrunk or shrink_pictures(copy, most)
        if fit:
            fit_columns(copy, source.with_name("fitted.ods"))
            copy = source.with_name("fitted.ods")
        if fit or shrunk:  # an ordinary old file is converted straight from the original
            chosen, read_as = copy, own
    result = convert(chosen, read_as, f"{program}_pdf_Export", "pdf")
    say(stage="checking")
    document = pypdfium2.PdfDocument(result)
    if len(document) > max_pages:
        raise Refused("too_many_pages")
    document[0].render(scale=0.2)  # fails if the page can't be drawn
    result.rename(output)
    return {"size": output.stat().st_size, "pages": len(document), "fonts": replaced_fonts(source, output), "shrunk": shrunk}


if __name__ == "__main__":
    watch_memory()
    main(to_pdf, sockets="/tmp")

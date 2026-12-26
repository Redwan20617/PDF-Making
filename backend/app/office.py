"""Turns a Word, Excel or PowerPoint file into a PDF with LibreOffice. See worker.py for how it's started.

LibreOffice is far larger than our other libraries, and Office files can point at other files and websites. So it gets
no macros, no links to follow, no network and no other files (sandbox.py).
"""

import io
import re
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

# For each tool: the type inside a new file and the parts inside an old one, then what LibreOffice calls them.
KINDS = {
    "word-to-pdf": (b"wordprocessingml.document.main+xml", ["WordDocument"], "MS Word 2007 XML", "MS Word 97", "writer"),
    "excel-to-pdf": (b"spreadsheetml.sheet.main+xml", ["Workbook", "Book"], "Calc MS Excel 2007 XML", "MS Excel 97", "calc"),
    "powerpoint-to-pdf": (b"presentationml.presentation.main+xml", ["PowerPoint Document"], "Impress MS PowerPoint 2007 XML", "MS PowerPoint 97", "impress"),
}

# Not DisableActiveContent: it also removes charts. The last one lets pictures leave memory at once, not after 10 seconds:
# Word files with many large ones then need far less. PowerPoint files don't.
SETTINGS = """<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting">
<prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop>
<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>
<prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop>
</item>
<item oor:path="/org.openoffice.Office.Common/Cache/GraphicManager">
<prop oor:name="GraphicAllowedIdleTime" oor:op="fuse"><value>0</value></prop>
</item>
</oor:items>"""

# Fonts that take exactly as much room as the Microsoft ones they stand in for.
SAME_SIZE = {"calibri", "cambria", "arial", "helvetica", "times new roman", "times", "courier new", "courier"}


def left_out(picture):
    """Whether LibreOffice will leave out this picture without a word, however much memory it has: it does from 1 GB."""
    Image.MAX_IMAGE_PIXELS = None  # only the size is read here
    try:
        with Image.open(picture, formats=["PNG", "JPEG", "TIFF", "GIF", "BMP"]) as image:
            bytes_each = 4 if image.format == "TIFF" else 1 if image.format == "GIF" or image.mode in ("1", "L") else 3
            return image.width * image.height * bytes_each >= 1024**3
    except Exception:  # not a picture, or a damaged one
        return False


def import_filter(source, kind):
    """Checks that the file is what the tool expects, and says how LibreOffice should read it."""
    main_part, old_parts, new, old, _ = KINDS[kind]
    data = source.read_bytes()
    if data.startswith(OLD_FORMAT):
        if "EncryptedPackage".encode("utf-16le") in data:
            raise Refused("document_locked")
        starts = [found.start() for found in re.finditer(rb"\x89PNG\r\n\x1a\n|\xff\xd8\xff", data)]  # of each PNG and JPEG
        if any(left_out(io.BytesIO(data[start : start + 1024**2])) for start in starts):
            raise Refused("too_complex")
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
            if any(left_out(package.open(part)) for part in package.infolist() if not part.filename.endswith((".xml", ".rels"))):
                raise Refused("too_complex")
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
    # It leaves out each picture it has no memory for, and still answers 0. One line each for malloc, realloc and calloc.
    enough = re.findall(rb"alloc\|.*?(\d+)\x1b\[00;00m", ran.stderr) == [b"0"] * 3
    if result.exists() and enough:
        return result
    # It also answers 0 when it couldn't read the file, and often when it had too little memory to.
    raise Refused("document_damaged" if ran.returncode == 0 and enough and not ran_short() else "too_complex")


def fit_columns(sheets, output):
    """Shrinks each sheet so that all its columns fit on the width of the page. `sheets` is in LibreOffice's own format."""
    with zipfile.ZipFile(sheets) as before, zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as after:
        for part in before.infolist():
            data = before.read(part)
            if part.filename == "styles.xml":
                data = re.sub(rb' style:scale-to(-pages|-X|-Y)?="[^"]*"', b"", data)
                data = data.replace(b"<style:page-layout-properties", b'<style:page-layout-properties style:scale-to-X="1" style:scale-to-Y="0"')
            after.writestr(part, data)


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
    if options.get("fit"):
        sheets = source.with_name("fitted.ods")
        fit_columns(convert(source, read_as, "calc8", "ods"), sheets)
        result = convert(sheets, "calc8", "calc_pdf_Export", "pdf")
    else:
        result = convert(source, read_as, f"{program}_pdf_Export", "pdf")
    say(stage="checking")
    document = pypdfium2.PdfDocument(result)
    if len(document) > max_pages:
        raise Refused("too_many_pages")
    document[0].render(scale=0.2)  # fails if the page can't be drawn
    result.rename(output)
    return {"size": output.stat().st_size, "pages": len(document), "fonts": replaced_fonts(source, output)}


if __name__ == "__main__":
    watch_memory()
    main(to_pdf, sockets="/tmp")

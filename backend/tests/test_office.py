import io
import json
import subprocess
import sys
import zipfile

import docx
import openpyxl
import pikepdf
import pypdfium2
import pytest
from docx.opc.packuri import PackURI
from docx.shared import Inches
from PIL import Image

from app import sandbox
from app.jobs import ROOT
from app.office import OLD_FORMAT, Refused, shrink_pictures
from tests import office_samples as samples


@pytest.fixture
def run(tmp_path):
    """Runs the program as jobs.py does. Returns the new PDF, if any, and what the program said."""

    def run(path, kind, memory=1536, **options):
        folder = tmp_path / f"job-{len(list(tmp_path.glob('job-*')))}"
        folder.mkdir()
        (folder / "input").write_bytes(path.read_bytes())
        command = [sys.executable, "-m", "app.office", folder / "input", folder / "output.pdf", json.dumps({"kind": f"{kind}-to-pdf"} | options), str(memory), "180", "200", "2000"]
        answer = subprocess.run(command, cwd=ROOT, env={"PATH": "/usr/bin"}, capture_output=True, text=True)
        assert not answer.stderr, answer.stderr
        news = json.loads(answer.stdout.splitlines()[-1])
        if "error" in news:
            assert not (folder / "output.pdf").exists()
            return None, news["error"]
        return pypdfium2.PdfDocument(folder / "output.pdf"), news["result"]

    return run


def text(document):
    return " ".join(" ".join(page.get_textpage().get_text_range() for page in document).split())


def has_red(page):
    return any(r > 200 and g < 60 and b < 60 for _, (r, g, b) in page.render(scale=0.5).to_pil().convert("RGB").getcolors(1 << 24))


@pytest.mark.parametrize("kind", [None, "doc:MS Word 97"])
def test_word(tmp_path, run, kind):
    source = samples.word(tmp_path / "in.docx")
    document, result = run(samples.old(source, kind) if kind else source, "word")
    assert len(document) == result["pages"] == 2
    words = text(document)
    assert all(part in words for part in ("Annual report", "our site", samples.BANGLA, "cell 3", "Page 2."))
    assert has_red(document[0])
    assert [item.get_title() for item in document.get_toc()] == ["Annual report"]
    with pikepdf.open(document._input) as pdf:
        assert [str(note.A.URI) for note in pdf.pages[0].Annots] == ["https://example.com/x"]
        fonts = [str(font.BaseFont) for font in pdf.pages[0].Resources.Font.values()]
    assert any("NotoSerifBengali" in font for font in fonts)
    assert not any("Arabic" in font for font in fonts)  # its tall lines would stretch the page: see app/fonts.conf
    assert result["fonts"] == ([] if kind else ["Nikosh"])  # only new formats can be checked for this


def test_a_font_set_by_a_style_is_named(tmp_path, run):
    document = docx.Document()
    document.styles["Normal"].font.name = "SutonnyMJ"
    document.styles["Quote"].font.name = "Unused"
    document.add_paragraph("Avgvi")
    document.save(tmp_path / "in.docx")
    assert run(tmp_path / "in.docx", "word")[1]["fonts"] == ["SutonnyMJ"]


@pytest.mark.parametrize("kind", [None, "xls:MS Excel 97"])
def test_excel_can_fit_all_columns_on_the_page(tmp_path, run, kind):
    source = samples.excel(tmp_path / "in.xlsx")
    source = samples.old(source, kind) if kind else source
    as_set_up, _ = run(source, "excel")
    assert len(as_set_up) > 1 and "Column 19" not in text(as_set_up).split("Column 0")[1].split("29")[0]
    fitted, result = run(source, "excel", fit=True)
    assert result["pages"] == 1 and "Column 0" in text(fitted) and "Column 19" in text(fitted)


@pytest.mark.parametrize("kind", [None, "ppt:MS PowerPoint 97"])
def test_powerpoint_keeps_text_and_charts(tmp_path, run, kind):
    source = samples.powerpoint(tmp_path / "in.pptx")
    document, result = run(samples.old(source, kind) if kind else source, "powerpoint")
    assert result["pages"] == 2 and "First slide" in text(document) and samples.BANGLA in text(document)
    assert has_red(document[1])


def test_unusable_files_are_explained(tmp_path, run):
    word = samples.word(tmp_path / "in.docx").read_bytes()
    bomb = tmp_path / "bomb.docx"
    with zipfile.ZipFile(samples.word(bomb), "a", zipfile.ZIP_DEFLATED) as package:
        package.writestr("word/media/big.png", bytes(501 * 1024**2))
    assert bomb.stat().st_size < 1_000_000
    for data, kind, code in (
        (word, "excel", "unsupported_file"),
        (word[:-1000], "word", "document_damaged"),
        (word.replace(b"word/document.xml", b"word/dokument.xml"), "word", "document_damaged"),
        (OLD_FORMAT + bytes(1000), "word", "unsupported_file"),
        (OLD_FORMAT + "WordDocument".encode("utf-16le") + bytes(1000), "word", "document_damaged"),
        (OLD_FORMAT + "EncryptedPackage".encode("utf-16le") + bytes(1000), "word", "document_locked"),
        (b"<html>not Office</html>", "word", "document_damaged"),
        (bomb.read_bytes(), "word", "too_complex"),
    ):
        (tmp_path / "bad").write_bytes(data)
        assert run(tmp_path / "bad", kind) == (None, code)


@pytest.mark.parametrize("memory", [260, 300, 380, 420])  # LibreOffice crashes at some, and at others says it can't load the file
def test_too_little_memory_is_explained(tmp_path, run, memory):
    assert run(samples.word(tmp_path / "in.docx"), "word", memory=memory) == (None, "too_complex")


@pytest.mark.parametrize("kind", [None, "ppt:MS PowerPoint 97"])
def test_no_picture_is_left_out(tmp_path, run, kind):
    """Together these need more memory than there is. LibreOffice would leave the last ones out and say nothing."""
    source = samples.slides(tmp_path / "in.pptx", [samples.picture("red", (8000 + index, 5000), "JPEG") for index in range(10)])
    document, result = run(samples.old(source, kind) if kind else source, "powerpoint")
    assert [has_red(page) for page in document] == [True] * 10
    assert result["shrunk"]


def test_a_picture_that_is_refused_memory_is_noticed(tmp_path, run):
    """It isn't in the folder that Office uses, so it isn't made smaller. LibreOffice stays far below the limit, and leaves it out."""
    document = docx.Document()
    document.add_picture(samples.picture("red", (12000, 9000)), Inches(5))
    next(part for part in document.part.package.iter_parts() if "/media/" in part.partname).partname = PackURI("/media/image1.png")
    document.save(tmp_path / "in.docx")
    assert run(tmp_path / "in.docx", "word", memory=800) == (None, "too_complex")
    assert has_red(run(tmp_path / "in.docx", "word")[0][0])


def test_only_the_largest_pictures_are_made_smaller(tmp_path):
    def saved(image, kind, **options):
        data = io.BytesIO()
        image.save(data, kind, **options)
        return data

    clear = Image.new("RGBA", (900, 900), (255, 0, 0, 90))
    cut = samples.picture("blue", (600, 500)).getvalue()[:200]
    deep = Image.frombytes("I;16B", (900, 700), b"\x50\x00" * 900 * 700)
    pictures = {
        "logo": samples.picture("green", (100, 50)),
        "photo": saved(Image.new("CMYK", (1000, 800)), "JPEG", dpi=(300, 300)),
        "clear": saved(clear, "PNG"),
        "scan": saved(Image.new("1", (1200, 1000)), "TIFF", compression="group4"),
        "deep": saved(deep, "TIFF"),
        "cut": io.BytesIO(cut),
    }
    source = tmp_path / "input"
    with zipfile.ZipFile(source, "w") as package:
        package.writestr("ppt/presentation.xml", "text")
        for name, data in pictures.items():
            package.writestr(f"ppt/media/{name}", data.getvalue())
    before = source.read_bytes()
    assert not shrink_pictures(source, 100_000_000) and source.read_bytes() == before
    assert shrink_pictures(source, 4_000_000)
    with zipfile.ZipFile(source) as package:
        assert package.read("ppt/presentation.xml") == b"text"
        after = {name: package.read(f"ppt/media/{name}") for name in pictures}
    assert after["logo"] == pictures["logo"].getvalue() and after["cut"] == cut
    seen = {name: Image.open(io.BytesIO(after[name])) for name in ("photo", "clear", "scan", "deep")}
    kinds = {"photo": ("JPEG", "CMYK"), "clear": ("PNG", "RGBA"), "scan": ("TIFF", "L"), "deep": ("TIFF", "L")}
    assert {name: (image.format, image.mode) for name, image in seen.items()} == kinds
    for name, image in seen.items():
        whole = Image.open(pictures[name])
        assert image.width < whole.width and abs(image.width / image.height - whole.width / whole.height) < 0.01
    with pytest.raises(Refused, match="too_complex"):  # the one that is cut off takes more than a quarter of this
        shrink_pictures(source, 3_000_000)
    with zipfile.ZipFile(source, "w") as package:
        package.writestr("ppt/media/drawing.emf", b" " * 300_000)
    assert not shrink_pictures(source, 1_300_000)
    with pytest.raises(Refused, match="too_complex"):
        shrink_pictures(source, 1_000_000)
    assert abs(seen["photo"].width / seen["photo"].info["dpi"][0] - 1000 / 300) < 0.02  # as wide as it was on paper
    assert seen["clear"].getpixel((0, 0)) == (255, 0, 0, 90)
    assert seen["deep"].getpixel((0, 0)) == 0x50


def test_a_document_cannot_pull_in_other_files(tmp_path, run):
    (tmp_path / "secret.txt").write_text("TOPSECRET")
    (tmp_path / "secret.png").write_bytes(samples.picture("red").getvalue())
    book = openpyxl.Workbook()
    book.active.append(["TOPSECRET"])
    book.save(tmp_path / "secret.xlsx")
    word, _ = run(samples.spying_word(tmp_path / "in.docx", tmp_path / "secret.txt", tmp_path / "secret.png"), "word")
    assert "TOPSECRET" not in text(word) and not any(has_red(page) for page in word)
    excel, _ = run(samples.spying_excel(tmp_path / "in.xlsx", tmp_path / "secret.txt", tmp_path / "secret.xlsx"), "excel")
    assert "TOPSECRET" not in text(excel)


@pytest.mark.skipif(not sandbox.fence_version(), reason="this machine can't fence files off")
@pytest.mark.parametrize("sockets", ["", ", '/tmp'"])
def test_a_program_reaches_only_its_own_folder(tmp_path, sockets):
    for name in ("mine", "other"):
        (tmp_path / name).mkdir()
        (tmp_path / name / "input").write_text("text")
    code = f"""
import os, subprocess
from pathlib import Path
from app.sandbox import restrict
here = Path({str(tmp_path)!r})
restrict(1024, 5, 10, here / 'mine'{sockets})
def works(action):
    try:
        action()
        return True
    except PermissionError:
        return False
print([
    works(lambda: (here / 'mine' / 'input').read_text()),
    works(lambda: (here / 'mine' / 'new').write_text('x')),
    works(lambda: (here / 'other' / 'input').read_text()),
    works(lambda: (here / 'other' / 'input').write_text('x')),
    works(lambda: os.listdir(here)),
    works(lambda: Path('/etc/passwd').read_text()),
    works(lambda: Path('/proc/self/environ').read_text()),
    subprocess.run(['/usr/bin/cat', here / 'other' / 'input'], capture_output=True).returncode == 0,
])"""
    answer = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True)
    assert answer.stdout.strip() == str([True, True] + [False] * 6), answer.stderr



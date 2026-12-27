import json
import subprocess
import sys

import docx
import openpyxl
import pikepdf
import pypdfium2
import pytest
from docx.shared import Pt, RGBColor
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageStat

from app import fonts
from app.jobs import ROOT
from app.layout import Layout
from app.reader import Box, Page, Shape, open_document
from app.scan import Scan, belongs
from app.tess import Word
from tests import office_samples as samples

OPEN = {"word": docx.Document, "excel": openpyxl.load_workbook}
SENTENCE = "The committee met on 14 March 2026 to review the annual budget, and every district must publish its accounts before the end of June."
BANGLA = "মাসিক ভাড়া প্রতি মাসের পাঁচ তারিখের মধ্যে পরিশোধ করতে হবে। বিদ্যুৎ ও পানির বিল ভাড়াটিয়া নিজে বহন করবেন।"
ROWS = [["Item", "Quantity", "Price"], ["Paper", "20", "1,850.00"], ["Pens", "500", "8.50"], ["Stapler", "12", "640.00"]]


@pytest.fixture(scope="module")
def typed(tmp_path_factory):
    """A page with a bold heading, a red line, a table, a picture and a blank to write on, and then a page of Bangla."""
    document = docx.Document()
    document.styles["Normal"].font.name = "Arial"
    title = document.add_paragraph().add_run("Budget report")
    title.bold, title.font.size = True, Pt(20)
    document.add_paragraph(SENTENCE)
    document.add_paragraph().add_run("Payment is late").font.color.rgb = RGBColor(200, 0, 0)
    table = document.add_table(len(ROWS), 3, style="Table Grid")
    for row, texts in enumerate(ROWS):
        for cell, text in zip(table.rows[row].cells, texts):
            cell.text = text
    document.add_paragraph()
    document.add_picture(samples.picture("green"), Pt(150))
    document.add_page_break()
    for _ in range(3):
        document.add_paragraph().add_run(BANGLA).font.name = "Noto Serif Bengali"
    path = tmp_path_factory.mktemp("typed") / "typed.docx"
    document.save(path)
    return samples.as_pdf(path)


def scanned(typed, turn=0, frame=0):
    """The same pages as a scanner would store them: pictures, a bit soft and crooked, on paper that isn't white. A copier
    can add a dark frame."""
    images = [page.render(scale=200 / 72).to_pil().convert("RGB").filter(ImageFilter.GaussianBlur(0.7)).point(lambda shade: 25 + shade * 0.8) for page in pypdfium2.PdfDocument(typed)]
    images = [image.rotate(turn, Image.Resampling.BICUBIC, expand=True, fillcolor=(229, 229, 229)) for image in images]
    for image in images:
        ImageDraw.Draw(image).rectangle((0, 0, image.width - 1, image.height - 1), outline=(45, 45, 45) if frame else None, width=frame)
    path = typed.with_name(f"scan{turn}-{frame}.pdf")
    images[0].save(path, resolution=200, save_all=True, append_images=images[1:])
    return path


@pytest.fixture
def run(tmp_path):
    """Runs the program as jobs.py does. Returns the new file, or None, and what the program said."""

    def run(path, kind="word", most=50, **options):
        folder = tmp_path / f"job-{len(list(tmp_path.glob('job-*')))}"
        folder.mkdir()
        (folder / "input").write_bytes(path.read_bytes())
        output = folder / "output"
        options = {"kind": kind, "language": "both", "pages": "", "tables_only": True, "one_sheet": True} | options
        answer = subprocess.run([sys.executable, "-m", "app.from_scan", folder / "input", output, json.dumps(options), "1536", "120", "200", str(most)], cwd=ROOT, env={"PATH": "/usr/bin"}, capture_output=True, text=True)
        assert not answer.stderr, answer.stderr
        news = json.loads(answer.stdout.splitlines()[-1])
        if "error" in news:
            return None, news["error"]
        news["result"]["preview"] = pypdfium2.PdfDocument(folder / "preview.pdf")
        with output.open("rb") as file:
            return OPEN[kind](file), news["result"]

    return run


@pytest.mark.parametrize("turn, frame", [(0, 0), (1.5, 0), (90, 0), (1.5, 45)], ids=["straight", "crooked", "sideways", "framed"])
def test_word(typed, run, turn, frame):
    document, result = run(scanned(typed, turn, frame))
    assert (result["pages"], len(result["preview"]), result["pictures"], result["unsure"]) == (2, 2, [], [])
    title, body, late = [paragraph for paragraph in document.paragraphs if paragraph.text.strip()][:3]
    normal = document.styles["Normal"].font
    look = lambda paragraph: (paragraph.runs[0].font.name or normal.name, (paragraph.runs[0].font.size or normal.size).pt, bool(paragraph.runs[0].bold))
    assert title.text == "Budget report" and look(title)[0] == "Arial" and look(title)[2] and 18.5 <= look(title)[1] <= 21.5
    assert body.text == SENTENCE and look(body)[0] == "Arial" and not look(body)[2] and 10.5 <= look(body)[1] <= 11.5
    color = late.runs[0].font.color.rgb
    assert late.text == "Payment is late" and color[0] > 150 and max(color[1:]) < 60
    assert [[cell.text for cell in row.cells] for row in document.tables[0].rows] == ROWS
    assert len(document.inline_shapes) + len(document.element.body.findall(".//{*}anchor")) == 1
    assert "\n".join(paragraph.text for paragraph in document.paragraphs).count(BANGLA) == 3
    assert not any(run.underline or run.font.strike for paragraph in document.paragraphs for run in paragraph.runs)  # the line on top of Bangla letters isn't one


def test_excel(typed, run):
    book, result = run(scanned(typed), "excel", pages="1")
    assert result["tables"] == 1
    assert [[cell.value for cell in row] for row in book.active.iter_rows()] == [ROWS[0], ["Paper", 20, 1850], ["Pens", 500, 8.5], ["Stapler", 12, 640]]


def test_typed_pages_keep_their_text(typed, run):
    path = typed.with_name("mixed.pdf")
    with pikepdf.open(typed) as pdf, pikepdf.open(scanned(typed)) as scan:
        pdf.pages[1] = scan.pages[1]
        pdf.save(path)
    document, result = run(path)
    text = "\n".join(paragraph.text for paragraph in document.paragraphs)
    assert SENTENCE in text and text.count(BANGLA) == 3 and result["pages"] == 2


def test_nothing_to_read(typed, tmp_path, run):
    blank = tmp_path / "blank.pdf"
    Image.new("L", (1654, 2339), 230).save(blank, resolution=200)
    assert run(blank) == (None, "nothing_read")
    assert run(scanned(typed), most=1) == (None, "too_many_to_read")
    path = typed.with_name("blank-first.pdf")
    with pikepdf.open(scanned(typed)) as pdf, pikepdf.open(blank) as other:
        pdf.pages[1] = other.pages[0]
        pdf.save(path)
    assert run(path)[1]["pictures"] == [2]


def test_colored_cells_and_words_in_a_drawing(tmp_path, run):
    """Numbers that nearly touch pale lines, a colored header, and a frame that's open on one side."""
    font = ImageFont.truetype(str(fonts.files()["LiberationSans-Regular.ttf"]), 34)
    page = Image.new("RGB", (1654, 2339), "white")
    pen = ImageDraw.Draw(page)
    pen.text((200, 120), SENTENCE[:60], "black", font)
    pen.rectangle((200, 300, 1100, 360), fill=(194, 211, 232))
    for row, texts in enumerate(ROWS):
        for column, text in enumerate(texts):
            x, y = 200 + 300 * column, 300 + 60 * row
            pen.rectangle((x, y, x + 300, y + 60), outline=(200, 200, 200), width=4)
            pen.text((x + 290, y + 12), text, "black", font, anchor="ra")
    for line in ((300, 900, 300, 1200), (300, 900, 900, 900), (300, 1200, 900, 1200)):
        pen.line(line, "black", 5)
    pen.text((420, 1030), "Stamp goes here", "black", font)
    pen.text((1300, 1500), "7", "black", font)  # Tesseract doesn't see a digit on its own
    pen.line((1300, 1700, 1300, 1724), "black", 1)
    pen.ellipse((800, 1300, 940, 1440), "green")
    pen.polygon((870, 1330, 825, 1425, 915, 1425), "white")  # what's left below looks like a line
    for y, label in ((1800, "Name:"), (1870, "Address:")):  # a form, with lines as long as the text could be
        pen.text((150, y), label, "black", font)
        pen.line((160 + font.getlength(label), y + 34, 1504, y + 34), "black", 4)
    pen.rectangle((0, 2000, 1654, 2100), fill=(160, 40, 40))
    pen.polygon((800, 2030, 860, 2050, 800, 2070), "white")  # something that can't be read
    pen.rectangle((0, 0, 1654, 40), fill=(20, 90, 160))
    pen.rectangle((0, 100, 30, 1900), fill=(120, 120, 120))  # the shadow of a scanner
    path = tmp_path / "drawn.pdf"
    page.save(path, resolution=200)

    book, _ = run(path, "excel")
    assert [[cell.value for cell in row] for row in book.active.iter_rows()] == [ROWS[0], ["Paper", 20, 1850], ["Pens", 500, 8.5], ["Stapler", 12, 640]]
    assert len({cell.fill.fgColor.rgb for cell in book.active[1]}) == 1 and book.active["A1"].fill.fill_type and not book.active["A2"].fill.fill_type

    document, result = run(path)
    shown = result["preview"][0].render(scale=200 / 72).to_pil()
    assert shown.convert("L").crop((400, 1010, 800, 1090)).getextrema()[0] < 90  # as text or as a picture, but never gone
    assert shown.getchannel("G").crop((780, 1280, 960, 1460)).getextrema()[0] > 50  # no black line on the logo
    assert shown.getchannel("G").crop((780, 2025, 880, 2075)).getextrema()[1] > 200  # white on the red bar
    red, _, blue = ImageStat.Stat(shown.crop((400, 5, 1200, 30))).mean
    assert blue - red > 100 and ImageStat.Stat(shown.convert("L").crop((0, 300, 60, 1800))).mean[0] > 250
    lines = [paragraph.text.strip() for paragraph in document.paragraphs]
    assert "7" in lines and [line[:9] for line in lines if "__" in line] == ["Name: ___", "Address: "]


def test_words_in_a_drawing_stay_in_its_picture(typed):
    """Scan.picture wipes away the words that are written as text. A word that became part of a drawing would be lost."""
    page = Page(open_document(typed), 0)
    page.ink = Scan.ink.__get__(page)  # which trusts the box
    late = next(piece for piece in page.pieces if "late" in piece.text)
    page.shapes.append(Shape(Box(late.box.x0 - 9, late.box.y0 - 9, late.box.x1 + 9, late.box.y1 + 9), "diagram"))
    written = Layout(page).words
    assert late not in written and late not in page.pieces and len(page.pieces) > 10


def test_a_digit_outside_the_box_of_its_word():
    """Tesseract's box can miss the first digit, which then counts as unread. It must not come twice, and a number that's really apart must stay."""
    digit = lambda text, left: Word(text, 95, (0, 1), left, 100, 20, 36)
    row = [type("Row", (), {"words": [Word("১৫,৫০০", 93, (1, 1, 1, 1), 130, 98, 150, 40)]})]
    assert not belongs(digit("২", 104), row) and not belongs(digit("১", 60), row) and not belongs(digit("১", 104)._replace(top=200), row)
    assert belongs(digit("১", 104), row) and row[0].words[0][3:] == (104, 98, 176, 40)
    assert belongs(digit("০", 285), row) and row[0].words[0].text == "১৫,৫০০"

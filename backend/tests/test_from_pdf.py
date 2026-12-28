import io
import json
import re
import subprocess
import sys

import docx
import openpyxl
import pikepdf
import pptx
import pypdfium2
import pytest
from docx.oxml.ns import qn
from pikepdf import Dictionary, Name
from PIL import Image, ImageColor

from app.excel import value_of
from app.jobs import ROOT
from app.reader import font_of
from tests import office_samples as samples
from tests.samples import picture

ENDING = {"word": "docx", "excel": "xlsx", "powerpoint": "pptx"}
OPEN = {"word": docx.Document, "excel": openpyxl.load_workbook, "powerpoint": pptx.Presentation}


@pytest.fixture(scope="module")
def report(tmp_path_factory):
    return samples.report(tmp_path_factory.mktemp("report"))


@pytest.fixture
def run(tmp_path):
    """Runs the program as jobs.py does. Returns the new file, or None, and what the program said."""

    def run(path, kind, pages="", memory=1536, most=200, **options):
        folder = tmp_path / f"job-{len(list(tmp_path.glob('job-*')))}"
        folder.mkdir()
        (folder / "input").write_bytes(path.read_bytes())
        output = folder / f"output.{ENDING[kind]}"
        options = {"kind": kind, "pages": pages, "tables_only": True, "one_sheet": True} | options
        answer = subprocess.run([sys.executable, "-m", "app.from_pdf", folder / "input", output, json.dumps(options), str(memory), "120", "200", str(most)], cwd=ROOT, env={"PATH": "/usr/bin"}, capture_output=True, text=True)
        assert not answer.stderr, answer.stderr
        if answer.returncode < 0:  # PDFium gave up without an answer, which jobs.py expects when memory runs out
            return None, "stopped"
        news = json.loads(answer.stdout.splitlines()[-1])
        if "error" in news:
            return None, news["error"]
        assert news["result"]["size"] == output.stat().st_size
        news["result"]["preview"] = pypdfium2.PdfDocument(folder / "preview.pdf")
        return OPEN[kind](output), news["result"]

    return run


def edited(path, change):
    """A copy of a PDF with something changed."""
    with pikepdf.open(path) as pdf:
        change(pdf)
        copy = path.with_name(f"{change.__name__}.pdf")
        pdf.save(copy)
    return copy


def words(text):
    return " ".join(text.split())


def test_word(report, run):
    document, result = run(report, "word")
    assert len(result["preview"]) == result["pages"] == len(pypdfium2.PdfDocument(report))
    assert result["pictures"] == result["recognized"] == []
    assert document.core_properties.title == "Report <1> & more"
    paragraphs = [paragraph for paragraph in document.paragraphs if paragraph.text.strip()]
    assert (paragraphs[0].text, paragraphs[0].style.name) == ("Annual report", "Heading 1")
    assert paragraphs[1].text == samples.SENTENCE * 4 + "This part is bold. our site"  # one paragraph, not one for each line
    assert [run.text.strip() for run in paragraphs[1].runs if run.bold] == ["This part is bold."]
    assert [(link.text, link.address) for link in paragraphs[1].hyperlinks] == [("our site", "https://example.com/x")]
    assert paragraphs[2].text == samples.BANGLA
    assert len(document.inline_shapes) == 1
    rows = [[cell.text for cell in row.cells] for row in document.tables[0].rows]
    assert rows == [*samples.ROWS, ["Total of all items", "Total of all items", "99.5"]]  # python-docx repeats a merged cell
    assert paragraphs[-1].text == "The last page has <tags> & signs."


def test_word_columns_and_page_numbers(report, run):
    document, _ = run(report, "word")
    assert [section._sectPr.find(qn("w:cols")).get(qn("w:num")) for section in document.sections] == ["1", "2", "1"]
    text = " ".join(paragraph.text for paragraph in document.paragraphs)
    assert re.findall(r"Part (\d) starts", text) == list("01234567")
    assert "Page 1" not in text  # it's in the footer, and counts by itself
    footer = document.sections[0].footer.paragraphs[0]
    assert words(footer.text).startswith("Page") and footer._p.find(qn("w:fldSimple")).get(qn("w:instr")) == "PAGE"


def test_excel(report, run):
    book, result = run(report, "excel")
    assert result["tables"] == 1 and len(book.worksheets) == 1
    sheet = book.active
    rows = [[cell.value for cell in row] for row in sheet.iter_rows()]
    assert rows[:4] == [["Item", "Amount", "Price"], ["Rice", 1200, 45.5], ["Oil", 1234567, -80], ["Phone", "01711000000", 0.12]]
    assert rows[4][:2] == ["=1+1", 3456] and sheet["A5"].data_type == "s"  # text that looks like a formula stays text
    assert sheet["C5"].is_date and sheet["A1"].font.name and sheet["B3"].number_format.startswith("[>=10000000]")
    assert rows[5][0] == "Total of all items" and rows[5][2] == 99.5
    assert [str(area) for area in sheet.merged_cells.ranges] == ["A6:B6"]


def test_excel_with_everything(report, run):
    book, _ = run(report, "excel", tables_only=False, one_sheet=False)
    assert book.sheetnames == ["Page 1", "Page 2", "Page 3"]
    first = [cell.value for row in book["Page 1"].iter_rows() for cell in row if cell.value]
    assert first[0] == "Annual report" and samples.BANGLA in first and 1234567 in first
    assert len(book["Page 1"]._images) == 1


def test_powerpoint(report, run):
    show, result = run(report, "powerpoint")
    pdf = pypdfium2.PdfDocument(report)
    assert len(show.slides) == len(result["preview"]) == len(pdf)
    assert [round(size / 12700) for size in (show.slide_width, show.slide_height)] == [round(size) for size in pdf[0].get_size()]
    first = show.slides[0]
    assert first.shapes.title.text == "Annual report"
    texts = [paragraph.text for shape in first.shapes if shape.has_text_frame for paragraph in shape.text_frame.paragraphs]
    assert samples.BANGLA in texts and samples.SENTENCE * 4 + "This part is bold. our site" in texts
    table = next(shape.table for shape in first.shapes if shape.has_table)
    assert [[cell.text for cell in row.cells] for row in table.rows][:5] == samples.ROWS
    assert table.cell(5, 0).is_merge_origin and table.cell(5, 0).span_width == 2
    assert sum(shape.shape_type == 13 for shape in first.shapes) == 1

    def places(document):
        page = document[0].get_textpage()
        return {word: page.get_charbox(page.search(word).get_next()[0]) for word in ("Annual", "committee", "Rice", "Total of")}

    before, after = places(pdf), places(result["preview"])
    for word, box in before.items():
        assert all(abs(a - b) < 4 for a, b in zip(box, after[word])), (word, box, after[word])


def test_choosing_pages(report, run):
    document, result = run(report, "word", pages="3,1-1")
    assert result["pages"] == 2 and "Part 0" not in " ".join(paragraph.text for paragraph in document.paragraphs)
    assert run(report, "word", pages="2-9") == run(report, "word", pages="0") == run(report, "word", pages="3-1") == (None, "invalid_options")
    assert run(report, "word", most=2) == (None, "too_many_to_convert")


def scan(pdf):
    """Puts a photo over the second page, and takes its text away."""
    page = pdf.pages[1]
    page.Resources = Dictionary(XObject=Dictionary(Im=picture(pdf, "rgb jpg")))
    page.Contents = pdf.make_stream(b"q 595 0 0 842 0 0 cm /Im Do Q")


def recognized_scan(pdf):
    scan(pdf)
    page = pdf.pages[1]
    page.Resources.Font = Dictionary(F=Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica))
    page.Contents = pdf.make_stream(b"q 595 0 0 842 0 0 cm /Im Do Q BT 3 Tr /F 12 Tf 72 700 Td (Words that a scanner recognised) Tj ET")


def torn_letters(pdf):
    """Takes away what says which letters the shapes stand for, as many programs do."""
    for item in pdf.objects:
        if isinstance(item, Dictionary) and "/ToUnicode" in item:
            del item["/ToUnicode"]


@pytest.mark.parametrize("kind", ENDING)
def test_scans(report, run, kind):
    mixed = edited(report, scan)
    file, result = run(mixed, kind, tables_only=False)
    assert file and result["pictures"] == [2]
    assert run(mixed, kind, pages="2") == (None, "no_text")
    file, result = run(edited(report, recognized_scan), kind, pages="2", tables_only=False)
    assert result["recognized"] == [2] and "scanner recognised" in result["preview"][0].get_textpage().get_text_range()


def test_files_that_cannot_be_read(tmp_path, report, run):
    assert run(edited(report, torn_letters), "word")[1] == "unreadable_text"
    assert run(report, "excel", pages="3") == (None, "no_tables")
    with pikepdf.open(report) as pdf:
        pdf.save(tmp_path / "locked.pdf", encryption=pikepdf.Encryption(user="secret", owner="secret"))
    assert run(tmp_path / "locked.pdf", "word") == (None, "password_required")
    (tmp_path / "broken.pdf").write_bytes(b"%PDF-1.7\nnothing here")
    assert run(tmp_path / "broken.pdf", "word") == (None, "file_damaged")


def test_a_file_that_needs_too_much_memory(report, run):
    assert run(report, "word", memory=100)[0] is None


def test_pictures_of_many_pages(tmp_path, run):
    """Only one page is open at a time, so a picture comes from a page that was opened again. One that's there twice is stored once."""
    source, colors = docx.Document(), ["red", "lime", "blue", "red"]
    for color in colors:
        source.add_paragraph(samples.SENTENCE)
        source.add_picture(samples.picture(color))
        source.add_page_break()
    source.save(tmp_path / "colors.docx")
    document, _ = run(samples.as_pdf(tmp_path / "colors.docx"), "word")
    parts = [document.part.related_parts[blip.get(qn("r:embed"))] for blip in document.element.body.iter(qn("a:blip"))]
    assert [Image.open(io.BytesIO(part.blob)).convert("RGB").getpixel((9, 9)) for part in parts] == [ImageColor.getrgb(color) for color in colors]
    assert parts[0] is parts[3] and len(set(parts)) == 3
    assert len({one.get("id") for one in document.element.body.iter(qn("wp:docPr"))}) == 4


def drawn(path, *pages, font=Name.Helvetica):
    """A PDF drawn by hand, with a font `S` that says which letters it has, as Word's do, and a picture `I`."""
    pdf = pikepdf.new()
    font = Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=font, Encoding=Name.WinAnsiEncoding)
    codes = "\n".join(f"<{n:02x}> <{ord(bytes([n]).decode('cp1252', 'replace')):04x}>" for n in range(32, 256))
    font.ToUnicode = pdf.make_stream(f"begincmap 1 begincodespacerange <00> <ff> endcodespacerange 224 beginbfchar {codes} endbfchar endcmap".encode())
    for content in pages:
        pdf.add_blank_page(page_size=(595, 842))
        pdf.pages[-1].Resources = Dictionary(Font=Dictionary(S=font), XObject=Dictionary(I=picture(pdf, "rgb jpg")))
        pdf.pages[-1].Contents = pdf.make_stream(content.encode("cp1252"))
    pdf.save(path)
    return path


def put(x, y, text, size=10):
    return f"BT /S {size} Tf {x} {y} Td ({text}) Tj ET "


BODY = "".join(put(72, 740 - 14 * n, samples.SENTENCE[:85]) for n in range(12))


def test_word_headers_and_footers(tmp_path, run):
    """A title page without, pages i and ii, and then pages 1 to 4 with a line above the number."""
    marks = ["", *(put(72, 800, "Yearly review") + put(510, 40, number) + "0.5 w 72 56 m 523 56 l S " for number in ("i", "ii", "1", "2", "3", "4"))]
    document, result = run(drawn(tmp_path / "numbered.pdf", *(BODY + mark for mark in marks)), "word")
    preview = [page.get_textpage().get_text_range().split() for page in result["preview"]]
    assert "Yearly" not in preview[0] and [page[-1] for page in preview[1:]] == ["i", "ii", "1", "2", "3", "4"]
    assert all(page.count("Yearly") == 1 for page in preview[1:])
    assert "Yearly" not in " ".join(paragraph.text for paragraph in document.paragraphs) and not document._body._body.findall(".//" + qn("w:pBdr"))  # the line isn't in the text either
    assert [dict(found.attrib) for section in document.sections if (found := section._sectPr.find(qn("w:pgNumType"))) is not None] == [{qn("w:fmt"): "lowerRoman", qn("w:start"): "1"}, {qn("w:start"): "1"}]
    document, result = run(tmp_path / "numbered.pdf", "word", pages="2,4,6-7")
    assert [page.get_textpage().get_text_range().split()[-1] for page in result["preview"]] == ["i", "1", "3", "4"]


def test_things_beside_each_other(tmp_path, run):
    """Words right against a table, and two pictures that almost touch."""
    lines = "".join(f"0.5 w 200 {y} m 400 {y} l S " for y in range(700, 801, 20)) + "".join(f"{x} 700 m {x} 800 l S " for x in (200, 300, 400))
    names = "".join(put(173, 786 - 20 * n, f"no.{n}") + put(210, 786 - 20 * n, f"Item {n}") + put(310, 786 - 20 * n, str(100 + n)) for n in range(5))
    path = drawn(tmp_path / "beside.pdf", lines + names + "q 220 0 0 330 72 300 cm /I Do Q q 220 0 0 330 295 300 cm /I Do Q ")
    _, result = run(path, "word")
    assert len(result["preview"]) == 1
    text = result["preview"][0].get_textpage()
    height = lambda words: text.get_charbox(text.search(words).get_next()[0])[1]
    assert all(abs(height(f"no.{n}") - height(f"Item {n}")) < 8 for n in range(5))  # in the same row, which is 20 high
    book, _ = run(path, "excel")
    assert [[cell.value for cell in row] for row in book.active.iter_rows()] == [[f"Item {n}", 100 + n] for n in range(5)]


def test_blanks_and_a_block_on_the_right(tmp_path, run):
    """The start of an invoice, with its number on the right, and blanks to write on. Lines of a table aren't blanks."""
    left = "".join(put(72, 780 - 18 * n, text) for n, text in enumerate(("Meghna Traders", "12 Lake Road, Dhanmondi", "Dhaka 1209", "Phone 01711-000000")))
    right = put(480, 786, "INVOICE", 14) + put(456, 768, "No. MT-2026-0148") + put(441, 750, "Date: 14 March 2026")
    blanks = put(72, 600, "Name:") + "0.7 w 104 598 m 300 598 l S " + put(310, 600, "Date:") + "338 598 m 520 598 l S "
    table = "".join(f"72 {y} m 272 {y} l S " for y in (500, 520, 540)) + "".join(f"{x} 500 m {x} 540 l S " for x in (72, 172, 272)) + put(76, 505, "Total") + put(180, 505, "12")
    document, result = run(drawn(tmp_path / "invoice.pdf", left + right + blanks + table), "word")
    text = result["preview"][0].get_textpage()
    place = lambda words: text.get_charbox(text.search(words).get_next()[0])
    assert abs(place("INVOICE")[0] - 480) < 8 and abs(place("No. MT")[0] - 456) < 8 and abs(place("Date: 14")[0] - 441) < 8
    assert place("No. MT")[1] - place("Date: 14")[1] > 10  # not joined into one line
    assert re.search("Name: _{20,}\s+Date: _{20,}", "\n".join(paragraph.text for paragraph in document.paragraphs))
    assert [cell.text for cell in document.tables[-1].rows[-1].cells] == ["Total", "12"]


def test_loose_letters_of_a_scanner(tmp_path, run):
    """Scanning programs often put their letters further apart than the letters of a font."""
    path = drawn(tmp_path / "loose.pdf", "q 595 0 0 842 0 0 cm /I Do Q 3 Tr 2 Tc " + "".join(put(72, 700 - 20 * n, "Every word stays in one piece", 9) for n in range(5)))
    document, result = run(path, "word")
    assert result["recognized"] == [1] and "Every word stays in one piece" in document.paragraphs[0].text


def test_old_bangla_fonts(tmp_path, run):
    """Bijoy's fonts draw Bangla for the codes of Latin letters, so the font has to stay, and every code too."""
    text = "evsjv‡`k miKvi cø\u00adU"
    path = drawn(tmp_path / "bijoy.pdf", *["".join(put(72, 740 - 40 * n, text) for n in range(5))], font=Name.SutonnyMJ)
    document, result = run(path, "word")
    paragraph = document.paragraphs[0]
    assert result["fonts"] == ["SutonnyMJ"] and paragraph.text == text and {run.font.name or document.styles["Normal"].font.name for run in paragraph.runs} == {"SutonnyMJ"}
    book, _ = run(path, "excel", tables_only=False)
    assert (book.active["A1"].value, book.active["A1"].font.name) == (text, "SutonnyMJ")
    show, _ = run(path, "powerpoint")
    assert text in " ".join(shape.text_frame.text for shape in show.slides[0].shapes if shape.has_text_frame)


@pytest.mark.parametrize(
    "text, value",
    [("1,234.50", 1234.5), ("12,34,567", 1234567), ("-5", -5), ("(1,000)", -1000), ("$12", 12), ("৳ ৫০০", 500), ("7.5%", 0.075), ("1.234,50", 1234.5), ("0.05", 0.05)]
    + [(text, text) for text in ("01711000000", "12,34", "1.2.3", "12-05-2026", "1234567890123456", "=2+2", "+880 1711", "A4", "1 2", "৪৫/২০২৬")],
)
def test_numbers(text, value):
    assert value_of(text)[0] == value


@pytest.mark.parametrize(
    "name, look",
    [("ABCDEF+TimesNewRomanPS-BoldMT", ("Times New Roman", True, False)), ("TimesNewRomanPSMT", ("Times New Roman", False, False)), ("Arial-BoldItalicMT", ("Arial", True, True))]
    + [("Helvetica-Oblique", ("Arial", False, True)), ("SegoeUI-Semibold", ("Segoe UI", True, False)), ("Calibri", ("Calibri", False, False)), ("NotoSerifBengali-Regular", ("Noto Serif Bengali", False, False))]
    + [(f"ABCDEF+{name}", (name, False, False)) for name in ("SolaimanLipi", "NikoshBAN", "SutonnyMJ", "SutonnyOMJ")],
)
def test_font_names(name, look):
    assert font_of(name, 0, 400) == look

"""Builds real Office files for the tests."""

import io
import struct
import subprocess
import zlib

import docx
import openpyxl
import pptx
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt
from PIL import Image
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE

BANGLA = "বাংলা লেখা: ক্ষমতা, প্রশ্ন, বিজ্ঞান, কর্তৃপক্ষ, স্বাস্থ্য"
LINK = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"


def picture(color, size=(300, 200)):
    data = io.BytesIO()
    Image.new("RGB", size, color).save(data, "PNG")
    return data


def picture_start(width, height):
    """The first 33 bytes of a PNG, which hold its size."""
    size = b"IHDR" + struct.pack(">II5B", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + size + struct.pack(">I", zlib.crc32(size))


def word(path, pages=2):
    document = docx.Document()
    document.add_heading("Annual report", 1)
    paragraph = document.add_paragraph("See ")
    link, run, text = (OxmlElement(f"w:{name}") for name in ("hyperlink", "r", "t"))
    link.set(qn("r:id"), document.part.relate_to("https://example.com/x", LINK + "hyperlink", is_external=True))
    text.text = "our site"
    run.append(text)
    link.append(run)
    paragraph._p.append(link)
    document.add_paragraph().add_run(BANGLA).font.name = "Nikosh"
    document.add_picture(picture("red"), Inches(2))
    table = document.add_table(2, 2)
    for index in range(4):
        table.cell(index // 2, index % 2).text = f"cell {index}"
    for page in range(2, pages + 1):
        document.add_page_break()
        document.add_paragraph(f"Page {page}. " + "word " * 300)
    document.save(path)
    return path


def excel(path):
    """One sheet that is too wide for a page."""
    book = openpyxl.Workbook()
    book.active.append([f"Column {index}" for index in range(20)])
    for row in range(30):
        book.active.append([row * index for index in range(20)])
    book.save(path)
    return path


def powerpoint(path):
    """Two slides. The second is a chart with one red bar."""
    show = pptx.Presentation()
    slide = show.slides.add_slide(show.slide_layouts[1])
    slide.shapes.title.text, slide.placeholders[1].text = "First slide", BANGLA
    data = CategoryChartData()
    data.categories, _ = ["Dhaka"], data.add_series("Sales", [5])
    chart = show.slides.add_slide(show.slide_layouts[6]).shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, 0, 0, show.slide_width, show.slide_height, data).chart
    fill = chart.plots[0].series[0].format.fill
    fill.solid()
    fill.fore_color.rgb = pptx.dml.color.RGBColor(255, 0, 0)
    show.save(path)
    return path


def photos(path, count, size):
    """One large picture on each slide or page."""
    show, document = pptx.Presentation(), docx.Document()
    for index in range(count):
        photo = picture((200, 20 * index, 0), size)
        if path.suffix == ".pptx":
            show.slides.add_slide(show.slide_layouts[6]).shapes.add_picture(photo, 0, 0, show.slide_width)
        else:
            document.add_picture(photo, Inches(6))
            document.add_page_break()
    (show if path.suffix == ".pptx" else document).save(path)
    return path


def old(path, kind):
    """The same file in the format that Office used before 2007."""
    profile = path.parent / "profile"
    subprocess.run(["soffice", f"-env:UserInstallation=file://{profile}", "--headless", "--convert-to", kind, "--outdir", path.parent, path], check=True, capture_output=True)
    return path.with_suffix(f".{kind.split(':')[0]}")


def spying_word(path, secret_text, secret_picture):
    """Asks for another file on the server in each way that Word allows."""
    document = docx.Document()
    for code in (f'INCLUDETEXT "{secret_text}"', f'INCLUDETEXT "file://{secret_text}"', f'INCLUDEPICTURE "file://{secret_picture}" \\d'):
        paragraph = document.add_paragraph()
        for kind in ("begin", None, "separate", "end"):
            run = paragraph.add_run()
            part = OxmlElement("w:fldChar" if kind else "w:instrText")
            if kind:
                part.set(qn("w:fldCharType"), kind)
                part.set(qn("w:dirty"), "true")
            else:
                part.text = f" {code} "
            run._r.append(part)
    document.add_picture(picture("blue"), Inches(2))
    shown = next(document.element.body.iter(qn("a:blip")))
    del shown.attrib[qn("r:embed")]
    shown.set(qn("r:link"), document.part.relate_to(f"file://{secret_picture}", LINK + "image", is_external=True))
    document.save(path)
    return path


def spying_excel(path, secret_text, secret_sheet):
    book = openpyxl.Workbook()
    for formula in (f"='file://{secret_sheet}'#$Sheet.A1", f'=_xlfn.WEBSERVICE("file://{secret_text}")', f"='[file://{secret_sheet}]Sheet'!A1"):
        book.active.append([formula])
    book.save(path)
    return path


def as_pdf(path):
    subprocess.run(["soffice", f"-env:UserInstallation=file://{path.parent / 'profile'}", "--headless", "--convert-to", "pdf", "--outdir", path.parent, path], check=True, capture_output=True)
    return path.with_suffix(".pdf")


ROWS = [["Item", "Amount", "Price"], ["Rice", "1,200", "৳45.50"], ["Oil", "12,34,567", "(80.00)"], ["Phone", "01711000000", "12%"], ["=1+1", "৩,৪৫৬", "2026-12-26"]]
SENTENCE = "The committee looked at every proposal in detail and wrote down what it thought of each one. "


def report(folder):
    """A PDF of three pages: text, a link, Bangla, a picture and a table; two columns; and a plain last page."""
    document = docx.Document()
    document.core_properties.title = "Report <1> & more"
    document.sections[0].footer.paragraphs[0].text = "Page "
    field = OxmlElement("w:fldSimple")
    field.set(qn("w:instr"), "PAGE")
    field.append(OxmlElement("w:r"))
    document.sections[0].footer.paragraphs[0]._p.append(field)
    title = document.add_heading("Annual report", 1)
    title.runs[0].font.size = Pt(24)
    paragraph = document.add_paragraph(SENTENCE * 4)
    paragraph.add_run("This part is bold. ").bold = True
    link, run, text = (OxmlElement(f"w:{name}") for name in ("hyperlink", "r", "t"))
    link.set(qn("r:id"), document.part.relate_to("https://example.com/x", LINK + "hyperlink", is_external=True))
    text.text = "our site"
    run.append(text)
    link.append(run)
    paragraph._p.append(link)
    document.add_paragraph().add_run(BANGLA).font.name = "Noto Serif Bengali"
    document.add_picture(picture("red"), Inches(2))
    table = document.add_table(0, 3, "Table Grid")
    for row in ROWS:
        for cell, value in zip(table.add_row().cells, row):
            cell.text = value
    total = table.add_row().cells
    total[0].merge(total[1]).text = "Total of all items"
    total[2].text = "99.5"
    columns = document.add_section()
    cols = columns._sectPr.find(qn("w:cols"))
    cols.set(qn("w:num"), "2")
    for number in range(8):
        document.add_paragraph(f"Part {number} starts here. " + SENTENCE * 3)
    last = document.add_section()
    last._sectPr.find(qn("w:cols")).set(qn("w:num"), "1")
    document.add_paragraph("The last page has <tags> & signs.")
    document.save(folder / "report.docx")
    return as_pdf(folder / "report.docx")

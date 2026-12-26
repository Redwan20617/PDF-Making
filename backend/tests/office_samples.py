"""Builds real Office files for the tests."""

import io
import subprocess

import docx
import openpyxl
import pptx
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches
from PIL import Image
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE

BANGLA = "বাংলা লেখা: ক্ষমতা, প্রশ্ন, বিজ্ঞান, কর্তৃপক্ষ, স্বাস্থ্য"
LINK = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"


def picture(color, size=(300, 200)):
    data = io.BytesIO()
    Image.new("RGB", size, color).save(data, "PNG")
    return data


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

import json
import re
import subprocess
import sys

import docx
import pikepdf
import pypdfium2
import pytest
from pikepdf import Array, Dictionary, Name
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from app import fonts, ocr, tess
from app.jobs import ROOT
from tests import office_samples as samples

BANGLA = [
    "দেশের উত্তরাঞ্চলে টানা বৃষ্টিতে নদীর পানি বিপৎসীমার ওপর দিয়ে প্রবাহিত হচ্ছে। স্থানীয় প্রশাসন শুকনো খাবার, বিশুদ্ধ পানি ও ওষুধ বিতরণ শুরু করেছে।",
    "মাসিক ভাড়া ১৫,৫০০ টাকা প্রতি মাসের ৫ তারিখের মধ্যে পরিশোধ করতে হবে। বিদ্যুৎ, গ্যাস ও পানির বিল ভাড়াটিয়া নিজে বহন করবেন।",
]
ENGLISH = ["The committee met on 14 March 2026 to review the annual budget.", "Late payments carry a fee of 1.5% per month, and every district must publish its accounts before 30 June."]


@pytest.fixture(scope="module")
def typed(tmp_path_factory):
    """A PDF with a page of Bangla and a page of English, as a program makes it."""
    document = docx.Document()
    for number, lines in enumerate((BANGLA, ENGLISH)):
        if number:
            document.add_page_break()
        for line in lines:
            document.add_paragraph().add_run(line).font.name = "Noto Serif Bengali"
    path = tmp_path_factory.mktemp("typed") / "typed.docx"
    document.save(path)
    return samples.as_pdf(path)


def scanned(typed, change=lambda image: image, dpi=200):
    """The same pages as a scanner would store them: pictures, a bit soft, on paper that isn't white."""
    images = [page.render(scale=dpi / 72).to_pil().convert("L") for page in pypdfium2.PdfDocument(typed)]
    images = [change(Image.blend(image.filter(ImageFilter.GaussianBlur(0.7)).point(lambda shade: 30 + shade * 0.75), Image.effect_noise(image.size, 40), 0.15)) for image in images]
    path = typed.with_name(f"scan{len(list(typed.parent.glob('scan*')))}.pdf")
    images[0].save(path, resolution=dpi, save_all=True, append_images=images[1:])
    return path


@pytest.fixture
def run(tmp_path):
    """Runs the program as jobs.py does. Returns the new PDF, or None, what the program said, and the text."""

    def run(path, most=50, **options):
        folder = tmp_path / f"job-{len(list(tmp_path.glob('job-*')))}"
        folder.mkdir()
        (folder / "input").write_bytes(path.read_bytes())
        options = {"pages": "", "language": "both", "again": False} | options
        answer = subprocess.run([sys.executable, "-m", "app.ocr", folder / "input", folder / "output.pdf", json.dumps(options), "1536", "120", "200", str(most)], cwd=ROOT, env={"PATH": "/usr/bin"}, capture_output=True, text=True)
        assert not answer.stderr, answer.stderr
        news = json.loads(answer.stdout.splitlines()[-1])
        if "error" in news:
            return None, news["error"], None
        assert news["result"]["size"] == (folder / "output.pdf").stat().st_size
        return pypdfium2.PdfDocument(folder / "output.pdf"), news["result"], (folder / "text.txt").read_text()

    return run


def wrong(text, lines):
    """How many of 100 letters are wrong."""
    text, wanted = (re.sub(r"\s+", " ", re.sub("[\u200c\u200d]", "", part)).strip() for part in (text, " ".join(lines)))
    row = list(range(len(wanted) + 1))
    for i, letter in enumerate(text, 1):
        above, row = row, [i]
        for j, other in enumerate(wanted, 1):
            row.append(min(above[j] + 1, row[-1] + 1, above[j - 1] + (letter != other)))
    return 100 * row[-1] / len(wanted)


def words_of(page):
    return page.get_textpage().get_text_range()


def shadow(image):
    return Image.composite(image, image.point(lambda shade: shade * 0.45), Image.linear_gradient("L").rotate(90).resize(image.size))


@pytest.mark.parametrize(
    "change",
    [
        lambda image: image,
        lambda image: image.rotate(3, expand=True, fillcolor=200),
        lambda image: image.rotate(90, expand=True),
        lambda image: image.rotate(-3, expand=True, fillcolor=200),
        shadow,
    ],
    ids=["straight", "crooked", "sideways", "crooked the other way", "in a shadow"],
)
def test_reading_a_scan(typed, run, change):
    scan = scanned(typed, change)
    made, result, text = run(scan)
    assert result == result | {"read": [1, 2], "kept": [], "empty": [], "unsure": [], "wrong": []}
    first, second = text.split("\f")
    assert wrong(first, BANGLA) < 3 and wrong(second, ENGLISH) < 1
    assert wrong(words_of(made[0]), BANGLA) < 3 and wrong(words_of(made[1]), ENGLISH) < 1  # the same words are in the PDF
    for before, after in zip(pypdfium2.PdfDocument(scan), made):
        assert before.render().to_pil().tobytes() == after.render().to_pil().tobytes()  # and it looks exactly as it did


@pytest.mark.parametrize("turn", [0, 90, 180, 270])
def test_words_lie_where_they_show(typed, run, turn):
    """Also when a page is stored turned, and shows only part of a larger sheet."""

    def place(page, word):
        return page.get_textpage().get_charbox(page.get_textpage().search(word).get_next()[0])[:2]  # its left and bottom

    with pikepdf.open(scanned(typed)) as pdf:
        page = pdf.pages[1]
        page.Rotate = turn
        page.MediaBox = Array([-40, -30, *(float(side) + 50 for side in page.MediaBox[2:])])
        page.CropBox = Array([10, 20, *page.MediaBox[2:]])
        pdf.save(typed.with_name("turned.pdf"))
    made, _, _ = run(typed.with_name("turned.pdf"), pages="2", language="english")
    for word in ("committee", "budget", "publish"):
        assert all(abs(a - b) < 3 for a, b in zip(place(made[1], word), place(pypdfium2.PdfDocument(typed)[1], word)))
    assert not words_of(made[0])  # the page that wasn't chosen


def test_upside_down_and_crooked(typed, run):
    made, result, text = run(scanned(typed, lambda image: image.rotate(177, expand=True, fillcolor=200)))
    assert result["read"] == [1, 2] and wrong(text.split("\f")[1], ENGLISH) < 1
    made.save(typed.with_name("made.pdf"))
    with pikepdf.open(typed.with_name("made.pdf")) as pdf:  # copying gives the right order once the page is turned
        pdf.pages[0].Rotate = 180
        pdf.pages[1].Rotate = 180
        pdf.save(typed.with_name("upright.pdf"))
    first, second = pypdfium2.PdfDocument(typed.with_name("upright.pdf"))
    assert wrong(words_of(first), BANGLA) < 3 and wrong(words_of(second), ENGLISH) < 1


def test_pages_that_have_text(typed, run):
    assert run(typed)[1] == "has_text"
    first = typed.with_name("first.pdf")
    run(scanned(typed), pages="1", language="bangla")[0].save(first)
    with pikepdf.open(first) as pdf:
        # Page 1 was read before. Page 2 is a scan with a typed page number. A typed page comes last.
        page = pdf.pages[1]
        page.Resources.Font = Dictionary(F=Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica))
        page.contents_add(b"BT /F 12 Tf 300 40 Td (Page 7 of 9) Tj ET")
        with pikepdf.open(typed) as other:
            pdf.pages.append(other.pages[1])
            pdf.save(typed.with_name("mixed.pdf"))
    made, result, text = run(typed.with_name("mixed.pdf"))
    assert (result["read"], result["kept"]) == ([2], [1, 3]) and wrong(text, ENGLISH) < 1  # without the page number, which is text already
    assert words_of(made[1]).count("Page 7 of 9") == 1

    made, result, text = run(typed.with_name("mixed.pdf"), again=True)
    assert (result["read"], result["kept"]) == ([1, 2], [3])
    assert wrong(words_of(made[0]), BANGLA) < 3  # once, not twice: the words of the first reading are gone


def test_old_bangla_fonts_and_lost_letters(typed, run):
    """Text that shows Bangla but is stored as other letters. It can be read only from how the page looks."""
    for number, change in enumerate((lambda font: font.__setitem__("/BaseFont", Name("/ABCDEF+SutonnyMJ")), lambda font: font.__delitem__("/ToUnicode"))):
        with pikepdf.open(typed) as pdf:
            for item in pdf.objects:
                if isinstance(item, Dictionary) and "/ToUnicode" in item:
                    change(item)
            pdf.save(typed.with_name(f"wrong{number}.pdf"))
        _, result, text = run(typed.with_name(f"wrong{number}.pdf"), pages="1")
        assert result["wrong"] == [1] and wrong(text, BANGLA) < 3


def test_nothing_to_read(tmp_path, run):
    noise = Image.effect_noise((1654, 2339), 90)
    noise.save(tmp_path / "noise.pdf", resolution=200)
    assert run(tmp_path / "noise.pdf")[1] == "nothing_read"
    Image.new("L", (1654, 2339), 235).save(tmp_path / "blank.pdf", resolution=200)
    assert run(tmp_path / "blank.pdf")[1] == "nothing_read"


def test_limits(typed, run):
    scan = scanned(typed)
    assert run(scan, most=1)[1] == "too_many_to_read" and run(scan, most=1, pages="2")[1]["read"] == [2]
    assert run(scan, pages="3")[1] == "invalid_options"
    with pikepdf.open(scan) as pdf:  # a page of 5 by 5 metres
        pdf.pages[1].MediaBox = Array([0, 0, 14400, 14400])
        pdf.pages[1].Contents = pdf.make_stream(re.sub(rb"[\d.]+ 0(\.0)? 0(\.0)? [\d.]+ 0(\.0)? 0(\.0)? cm", b"14400 0 0 14400 0 0 cm", pdf.pages[1].Contents.read_bytes()))
        pdf.save(typed.with_name("huge.pdf"))
    assert run(typed.with_name("huge.pdf"), pages="2")[1]["read"] == [2]


def test_which_way_up_without_being_told(typed, tmp_path, monkeypatch):
    """A browser can't ask Tesseract how a page lies, so each way is tried. A table's columns can look like lines on their side."""
    monkeypatch.setattr(tess, "way_up", lambda path: None)
    page = pypdfium2.PdfDocument(scanned(typed))[1].render(scale=200 / 72).to_pil().convert("L")
    for lies in (0, 90, 180, 270):
        words, _, turned, _ = tess.read(page.rotate(lies, expand=True), tmp_path / "page.pgm", "ben+eng")
        assert round(turned) % 360 == -lies % 360 and wrong(" ".join(word.text for word in words), ENGLISH) < 2
    table, font = Image.new("L", (1200, 1300), 255), ImageFont.truetype(str(fonts.files()["LiberationSans-Regular.ttf"]), 28)
    for n in range(125):
        ImageDraw.Draw(table).text((170 + 200 * (n // 25), 160 + 38 * (n % 25)), str(100 + n), 0, font)
    words, _, turned, _ = tess.read(table, tmp_path / "table.pgm", "ben+eng")
    assert round(turned) == 0 and len({word.text for word in words} & {str(100 + n) for n in range(125)}) > 110


def test_bangla_that_was_taken_for_english(typed, tmp_path):
    """Doubtful English words are read again as Bangla. Real ones stay, also when Tesseract wasn't sure of them."""
    picture = pypdfium2.PdfDocument(typed)[0].render(scale=200 / 72).to_pil().convert("L")
    words, *_ = tess.read(picture, tmp_path / "page.pgm", "ben")
    spoiled = [word._replace(text="AAS!", sure=60) if word.text == "প্রশাসন" else word for word in words]
    assert spoiled != words and [word.text for word in tess.look_again(picture, spoiled, tmp_path / "again.pgm")] == [word.text for word in words]
    picture = pypdfium2.PdfDocument(typed)[1].render(scale=200 / 72).to_pil().convert("L")
    words = [word._replace(sure=40) for word in tess.read(picture, tmp_path / "page.pgm", "ben+eng")[0]]
    assert [word.text for word in tess.look_again(picture, words, tmp_path / "english.pgm")] == [word.text for word in words]
    assert [word.text for word in tess.full_stops([word._replace(text=text) for word, text in zip(words, ("ঢাকা", "|", "Home", "|", "About"))])] == ["ঢাকা", "।", "Home", "|", "About"]


def test_numbers_that_look_like_letters(tmp_path, monkeypatch):
    """Where Bangla has Bangla numbers, "be" is ৮৫ if it stands alone. In a line of English it's a word."""
    monkeypatch.setattr(tess, "look", lambda *_: [])  # reading it again doesn't help
    lines = ["রহিম উদ্দিন ৭৮", "be", "to be sure", "80", "সালমা খাতুন ৭২", "ফাতেমা বেগম"]
    words = [tess.Word(text, 60, (1, 1, 1, line), 40 * n, 40 * line, 30, 20) for line, texts in enumerate(lines) for n, text in enumerate(texts.split())]
    again = tess.look_again(Image.new("L", (400, 400), 255), words, tmp_path / "page.pgm")
    assert " ".join(word.text for word in again) == " ".join(lines).replace("be", "৮৫", 1)
    mixed = [tess.Word(text, 80, (1, 1, 1, n), 0, 40 * n, 30, 20) for n, text in enumerate(["ফলাফল", "Result", "GPA", "Year", "¢.00"])]
    monkeypatch.setattr(tess, "look_at", lambda parts, *_: [[tess.Word("৫.০০", 39, (1, 1), 0, 0, 30, 20)]])
    assert tess.look_again(Image.new("L", (400, 400), 255), mixed, tmp_path / "mixed.pgm")[-1].text == "৫.০০"


def test_lines_become_paragraphs():
    """Each line is (text, left, top). A letter is 10 wide and a line 20 high."""

    def text(*lines):
        words = []
        for number, (line, left, top) in enumerate(lines):
            for word in line.split(" "):
                if word:
                    words.append(tess.Word(word, 90, (1, left // 900, number, 1), left, top, 10 * len(word), 20))
                left += 10 * len(word) + 10
        return ocr.plain(words)

    first, second = "The committee met on Monday to review the budget and to", "agree on a date."
    assert text((first, 0, 0), (second, 0, 30), ("Next paragraph", 0, 75)) == f"{first} {second}\n\nNext paragraph"
    assert text((first, 0, 0), (second, 0, 30), (first, 40, 60)) == f"{first} {second}\n{first}"  # the first line of a paragraph is moved in
    assert text(("It is a long line about the infor-", 0, 0), ("mation in it.", 0, 30)) == "It is a long line about the information in it."
    assert text(("Abdul Karim", 0, 0), ("House 12, Road 5", 0, 30), ("Dhaka 1205", 0, 60)) == "Abdul Karim\nHouse 12, Road 5\nDhaka 1205"
    assert text((f"1. {first}", 0, 0), ("continue here for a while", 30, 30), (f"২. {second}", 0, 60)) == f"1. {first} continue here for a while\n২. {second}"
    assert text((f"Paper{' ' * 40}450.00", 0, 0), (f"Pen{' ' * 40}1,250.00", 0, 30)) == "Paper 450.00\nPen 1,250.00"
    assert text((first, 0, 0), (second, 0, 30), ("Top of the next column", 900, 0)) == f"{first} {second}\n\nTop of the next column"

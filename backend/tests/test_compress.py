import json

import pikepdf
import pypdfium2
import pytest
from PIL import Image, ImageChops

from app import compress as engine
from tests.samples import CHANGED, LEFT_ALONE, add_page, picture, write


@pytest.fixture
def run(tmp_path, capsys):
    def run(source, **options):
        output = tmp_path / "output.pdf"
        engine.compress(source, output, options or {"level": "balanced"}, 2000)
        return output, json.loads(capsys.readouterr().out.splitlines()[-1])["result"]

    return run


def image_of(page):
    return next(iter(page.Resources.XObject.values()))


def furthest_color(before, after, page):
    """The largest color difference in any small area of a page."""
    small = [pypdfium2.PdfDocument(path)[page].render(scale=1).to_pil().convert("RGB").resize((40, 30), Image.Resampling.BOX) for path in (before, after)]
    return max(high for _, high in ImageChops.difference(*small).getextrema())


def test_every_kind_of_picture_gets_smaller_and_keeps_its_colors(tmp_path, run):
    source = write(tmp_path / "in.pdf", *CHANGED)
    output, result = run(source)
    assert result["size"] == output.stat().st_size < result["original"] * 0.2
    with pikepdf.open(source) as before, pikepdf.open(output) as after:
        assert after.check_pdf_syntax() == []
        for index, kind in enumerate(CHANGED):
            old, new = image_of(before.pages[index]), image_of(after.pages[index])
            assert len(new.read_raw_bytes()) < len(old.read_raw_bytes()) * 0.5, kind
            assert new.Width == 625, kind  # 300 points at 150 pixels an inch
            assert furthest_color(source, output, index) < 16, kind


def test_pictures_that_need_exact_colors_are_left_alone(tmp_path, run):
    source = write(tmp_path / "in.pdf", *LEFT_ALONE)
    output, _ = run(source, level="strong")
    for index, kind in enumerate(LEFT_ALONE):
        assert furthest_color(source, output, index) == 0, kind


def test_levels_and_custom_settings(tmp_path, run):
    source = write(tmp_path / "in.pdf", "rgb jpg")
    sizes = [run(source, **options)[1]["size"] for options in ({"level": "light"}, {"level": "balanced"}, {"level": "strong"}, {"dpi": 72, "quality": 20})]
    assert sizes == sorted(sizes, reverse=True) and len(set(sizes)) == 4


def test_a_picture_keeps_the_detail_its_largest_use_needs(tmp_path, run):
    pdf = pikepdf.new()
    image = pdf.make_indirect(picture(pdf, "rgb jpg"))
    add_page(pdf, image, "30 0 0 20 50 50")
    add_page(pdf, image, "0 200 -300 0 350 50")  # turned
    form = pdf.make_stream(b"/I Do", Type=pikepdf.Name.XObject, Subtype=pikepdf.Name.Form, BBox=pikepdf.Array([0, 0, 1, 1]), Matrix=pikepdf.Array([360, 0, 0, 240, 0, 0]), Resources=pikepdf.Dictionary(XObject=pikepdf.Dictionary(I=image)))
    add_page(pdf, form, "1 0 0 1 0 0")
    pdf.save(tmp_path / "in.pdf")
    output, result = run(tmp_path / "in.pdf")
    assert result["page"] == 0
    with pikepdf.open(output) as after:
        assert image_of(after.pages[0]).Width == 938  # 300 points for its 800 rows, so 625 rows


def test_the_page_with_the_largest_change_is_named(tmp_path, run):
    pdf = pikepdf.new()
    add_page(pdf, picture(pdf, "rgb jpg"), "60 0 0 40 50 50")
    add_page(pdf, picture(pdf, "gray jpg"))
    pdf.save(tmp_path / "in.pdf")
    assert run(tmp_path / "in.pdf")[1]["page"] == 1


def test_everything_else_in_the_file_stays(tmp_path, run):
    pdf = pikepdf.new()
    page = add_page(pdf, picture(pdf, "rgb jpg"))
    page.Annots = pdf.make_indirect(pikepdf.Array([pdf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Annot, Subtype=pikepdf.Name.Widget, FT=pikepdf.Name.Tx, T="name", V="Rahim", Rect=[0, 0, 50, 20], P=page.obj))]))
    pdf.Root.AcroForm = pikepdf.Dictionary(Fields=pikepdf.Array([page.Annots[0]]))
    page.PieceInfo = pikepdf.Dictionary(App=pikepdf.Dictionary(Private="secret"))
    with pdf.open_outline() as outline:
        outline.root.append(pikepdf.OutlineItem("Chapter", 0))
    pdf.docinfo["/Title"] = "বাংলা"
    pdf.save(tmp_path / "in.pdf")
    output, _ = run(tmp_path / "in.pdf")
    with pikepdf.open(output) as after:
        assert str(after.Root.AcroForm.Fields[0].V) == "Rahim"
        assert str(after.docinfo["/Title"]) == "বাংলা"
        assert "/PieceInfo" not in after.pages[0].obj
        with after.open_outline() as outline:
            assert [item.title for item in outline.root] == ["Chapter"]


def test_a_chosen_size_gets_the_best_quality_that_fits(tmp_path, run):
    source = write(tmp_path / "in.pdf", "rgb jpg", "rgb flate")
    target = 150_000
    output, result = run(source, target=target)
    assert result["reached"] and result["size"] == output.stat().st_size <= target
    sizes = [engine.attempt(source, tmp_path / "try.pdf", setting, lambda *_: None)[0] for setting in engine.LADDER]
    assert result["size"] == max(size for size in sizes if size <= target)

    output, result = run(source, target=1000)
    assert not result["reached"] and result["size"] == output.stat().st_size == min(sizes)


def test_a_color_mistake_never_reaches_the_visitor(tmp_path, run, monkeypatch):
    real = engine.shrink

    def wrong(picture, *rest):
        done = real(picture, *rest)
        picture.Decode = pikepdf.Array([1, 0] * 3)
        return done

    monkeypatch.setattr(engine, "shrink", wrong)
    source = write(tmp_path / "in.pdf", "rgb jpg")
    output, result = run(source)
    assert furthest_color(source, output, 0) == 0
    assert result["page"] is None


def test_locked_and_damaged_files_are_refused(tmp_path, run):
    locked = write(tmp_path / "locked.pdf", "one bit", encryption=pikepdf.Encryption(user="x", owner="y"))
    limited = write(tmp_path / "limited.pdf", "one bit", encryption=pikepdf.Encryption(user="", owner="y"))
    (tmp_path / "broken.pdf").write_bytes(b"%PDF-1.7\nnothing useful")
    for path, code in ((locked, "password_required"), (limited, "password_required"), (tmp_path / "broken.pdf", "file_damaged")):
        with pytest.raises(engine.Refused, match=code):
            run(path)

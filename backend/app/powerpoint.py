"""Writes pages as PowerPoint slides: everything at its own place, with text you can edit, real tables and separate pictures."""

import io
import math
import re
from xml.sax.saxutils import escape, quoteattr

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.opc.constants import RELATIONSHIP_TYPE
from pptx.oxml import parse_xml

from .layout import BULLET, SOFT, Divider, Figure, Line, Paragraph, Table, blocks_of, join, lay_flat, lines_of, marker_of, vocabulary
from .reader import Box, around
from .word import clean, fit, natural, picture_of
from .worker import counted

SPACES = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
PLAIN = "{2D5ABB26-0587-4C30-8999-92F81FD0307C}"  # the table style without lines and colors
ALIGN = {"left": "l", "center": "ctr", "right": "r", "justify": "just"}
INCH = 72


def emu(points):
    return round(points * 12700)


class Writer:
    def __init__(self, title=""):
        self.show = Presentation()
        properties = self.show.core_properties
        properties.author, properties.title, properties.comments = "", title[:200], ""

    def write(self, layouts):
        self.words = vocabulary(layouts)
        first = layouts[0].page
        most = max(first.width, first.height)
        self.scale = min(1, 56 * INCH / most) if most > INCH else INCH / most  # what PowerPoint allows
        self.wide, self.high = max(INCH, first.width * self.scale), max(INCH, first.height * self.scale)
        self.show.slide_width, self.show.slide_height = emu(self.wide), emu(self.high)
        for layout in counted(layouts, "writing"):
            self.slide(layout)
        return self.show

    def slide(self, layout):
        page = layout.page
        self.layout = layout
        # All slides of a file have one size, so a page of another size is made to fit.
        self.scale = min(self.wide / page.width, self.high / page.height)
        self.left, self.top = (self.wide - page.width * self.scale) / 2, (self.high - page.height * self.scale) / 2
        blocks = blocks_of(layout.bands)
        heading = self.title_of(blocks)
        self.sheet = self.show.slides.add_slide(self.show.slide_layouts[5 if heading else 6])
        self.title = self.sheet.shapes.title
        self.heading = heading
        for shape in layout.behind:
            if shape.kind == "fill":
                fill = self.sheet.background.fill
                fill.solid()
                fill.fore_color.rgb = rgb(shape.color)
            else:
                self.picture(Figure(shape.box, shape.objects, "behind"))
        for figure in sorted((figure for figure in layout.figures if figure.kind == "behind"), key=lambda figure: -figure.box.width * figure.box.height):
            self.picture(figure)
        self.over = []  # goes on top, so it's written last
        self.blocks(blocks)
        for write in self.over:
            write()
        self.turned()
        if self.title is not None:  # above the pictures
            self.title._element.getparent().append(self.title._element)

    def title_of(self, blocks):
        """The largest text in the upper part of the page, if it stands out."""
        page = self.layout.page
        texts = [block for block in every(blocks) if isinstance(block, Paragraph) and len(block.lines) <= 3 and block.box.y0 < 0.45 * page.height and any(char.isalpha() for char in block.lines[0].text)]
        best = max(texts, key=lambda block: block.size, default=None)
        return best if best and best.size >= 1.25 * self.layout.size else None

    def place(self, box):
        return emu(self.left + box.x0 * self.scale), emu(self.top + box.y0 * self.scale), emu(box.width * self.scale), emu(box.height * self.scale)

    # What stands on a slide

    def blocks(self, blocks):
        group = []
        for block in [part for block in blocks for part in (apart(block) if isinstance(block, Paragraph) and block.tabs else [block])]:
            if group and not (isinstance(block, Paragraph) and goes_on(group[-1], block) and self.heading not in (block, group[-1])):
                self.text(group)
                group = []
            if isinstance(block, Paragraph):
                group.append(block)
            elif isinstance(block, Figure):
                self.picture(block)
            elif isinstance(block, Divider):
                self.line(block)
            elif isinstance(block, Table):
                if len(block.cells) == 1:
                    self.box(block.cells[0])
                elif block.beside or (not block.lines and crowded(block)):
                    for cell in block.cells:
                        self.blocks(cell.blocks)
                else:
                    self.table(block)
        if group:
            self.text(group)

    def picture(self, figure):
        self.sheet.shapes.add_picture(io.BytesIO(picture_of(self.layout.page, figure)), *self.place(figure.box))

    def line(self, divider):
        box = divider.box
        middle = (box.y0 + box.y1) / 2
        line = self.sheet.shapes.add_connector(1, *(emu(value) for value in (self.left + box.x0 * self.scale, self.top + middle * self.scale, self.left + box.x1 * self.scale, self.top + middle * self.scale)))
        line.line.color.rgb, line.line.width = rgb(divider.color or "000000"), emu(max(0.25, divider.width * self.scale))

    def box(self, cell):
        """A frame or a colored area, with what's on it."""
        if cell.fill or cell.edges:
            shape = self.sheet.shapes.add_shape(1, *self.place(cell.box))
            shape.shadow.inherit = False
            if cell.fill:
                shape.fill.solid()
                shape.fill.fore_color.rgb = rgb(cell.fill)
            else:
                shape.fill.background()
            if len(cell.edges) == 4:
                color, width = cell.edges["top"]
                shape.line.color.rgb, shape.line.width = rgb(color), emu(width * self.scale)
            else:
                shape.line.fill.background()
                for side, (color, width) in cell.edges.items():
                    self.edge(cell.box, side, color, width)
        self.over.append(lambda: self.blocks(cell.blocks))

    def edge(self, box, side, color, width):
        ends = {"top": (box.x0, box.y0, box.x1, box.y0), "bottom": (box.x0, box.y1, box.x1, box.y1), "left": (box.x0, box.y0, box.x0, box.y1), "right": (box.x1, box.y0, box.x1, box.y1)}[side]
        line = self.sheet.shapes.add_connector(1, *(emu(shift + value * self.scale) for shift, value in zip((self.left, self.top) * 2, ends)))
        line.line.color.rgb, line.line.width = rgb(color), emu(width * self.scale)

    # Text

    def text(self, group):
        """Paragraphs that follow each other, in one text box."""
        box = around(block.box for block in group)
        first = group[0].lines[0]
        single = all(len(block.lines) == 1 for block in group)
        top = first.base - rise(group[0])
        width = box.width + (1 if group[0].align == "justify" else max(3, 0.03 * box.width))
        frame = Box(box.x0, top, box.x0 + max(width, 4), max(box.y1, top + 4))
        if group[0].align in ("center", "right"):  # wider on both sides, or on the left
            more = width - box.width
            frame = frame._replace(x0=box.x0 - more, x1=box.x1 + (more if group[0].align == "center" else 0))
        body = f'<a:bodyPr wrap="{"none" if single else "square"}" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>'
        body += self.paragraphs(group, frame)
        x, y, w, h = self.place(frame)
        if self.heading in group:
            shape = self.title
            shape.left, shape.top, shape.width, shape.height = x, y, w, h
        else:
            shape = self.sheet.shapes.add_textbox(x, y, w, h)
        old = shape._element.txBody
        old.getparent().replace(old, parse_xml(f"<p:txBody {SPACES}>{body}</p:txBody>"))
        return shape

    def paragraphs(self, group, frame):
        """The XML of some paragraphs whose text starts at the left edge of `frame`."""
        made, bottom = [], frame.y0
        for block in group:
            first = block.lines[0]
            before = first.base - rise(block) - bottom
            bottom = block.lines[-1].base - rise(block) + pitch_of(block)
            left = first.box.x0 if block.align in ("left", "justify") else frame.x0
            if len(block.lines) > 1 and block.align in ("left", "justify"):
                left = min(line.box.x0 for line in block.lines[1:])
            hang = first.box.x0 - left if block.align in ("left", "justify") else 0
            bullet = block.first < 0 and marker_of(first) and BULLET.match(first.pieces[0].text)
            lead = block.first < 0 and marker_of(first) and not bullet and len(first.pieces) > 1
            if (bullet or lead) and len(first.pieces) > 1:
                left = min(left, first.pieces[1].box.x0) if len(block.lines) > 1 else first.pieces[1].box.x0
                hang = first.box.x0 - left
            widest = max((natural(line) for line in block.lines), default=0)
            indent = max(0, min(left - frame.x0, frame.width - widest - 0.5)) if widest else max(0, left - frame.x0)
            values = f'marL="{emu(indent * self.scale)}" indent="{emu(max(-indent, hang) * self.scale)}" algn="{ALIGN[block.align]}"'
            tight = len(block.lines) == 1 and frame.height < 1.2 * block.size  # a row that's lower than ordinary lines
            inside = f'<a:lnSpc><a:spcPts val="{points((frame.height if tight else pitch_of(block)) * self.scale)}"/></a:lnSpc>' if len(block.lines) > 1 or tight else '<a:lnSpc><a:spcPct val="100000"/></a:lnSpc>'
            inside += f'<a:spcBef><a:spcPts val="{points(max(0, before) * self.scale) if made else 0}"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft>'
            inside += '<a:buFont typeface="Arial"/><a:buChar char="•"/>' if bullet else "<a:buNone/>"
            stops, starts = [], set()
            for key, place, side in block.tabs:
                starts.add(key)
                stops.append((block.box.x0 - block.indent - block.first + place - frame.x0 if side == "left" else next((piece.box.x1 for piece in first.pieces[::-1])) - frame.x0, side))
            if lead:
                starts.add(id(first.pieces[1]))
                stops.append((indent, "left"))
            if stops:
                inside += "<a:tabLst>" + "".join(f'<a:tab pos="{emu(max(0, place) * self.scale)}" algn="{"r" if side == "right" else "l"}"/>' for place, side in stops) + "</a:tabLst>"
            made.append(f"<a:p><a:pPr {values}>{inside}</a:pPr>{self.runs(block, frame.x1 - left, starts, 1 if bullet else 0)}</a:p>")
        return "".join(made)

    def runs(self, block, room, starts=(), skip=0):
        runs = []  # [look, text]
        for number, line in enumerate(block.lines):
            pieces = line.pieces[skip:] if number == 0 else line.pieces
            for index, piece in enumerate(pieces):
                look = (piece.style._replace(size=line.size if piece.raised else piece.style.size), piece.link, piece.raised, piece.underline, piece.strike, piece.marker)
                text = piece.text + (" " if piece.space and index < len(pieces) - 1 else "")
                if id(piece) in starts:
                    if runs:
                        runs[-1][1] = runs[-1][1].rstrip(" ")
                    text = "\t" + text
                if index == len(pieces) - 1 and number < len(block.lines) - 1:
                    text = join(text, block.lines[number + 1].pieces[0].text, self.words)
                if runs and runs[-1][0] == look:
                    runs[-1][1] += text
                else:
                    runs.append([look, text])
        spacing = 5 * fit(block, room) if len(block.lines) > 1 else 0
        return "".join(self.run(look, text, spacing) for look, text in runs if text)

    def run(self, look, text, spacing):
        style, link, raised, underline, strike, marker = look
        values = f'lang="{language(text)}" sz="{points(style.size * self.scale)}" b="{int(style.bold)}" i="{int(style.italic)}"'
        values += ' u="sng"' * bool(underline) + ' strike="sngStrike"' * bool(strike) + (f' spc="{spacing}"' if spacing else "") + (f' baseline="{30000 if raised > 0 else -25000}"' if raised else "")
        inside = f'<a:solidFill><a:srgbClr val="{style.color}"/></a:solidFill>'
        if marker:
            inside += f'<a:highlight><a:srgbClr val="{marker}"/></a:highlight>'
        inside += "".join(f"<a:{kind} typeface={quoteattr(clean(style.font))}/>" for kind in ("latin", "ea", "cs"))
        if link:
            inside += f'<a:hlinkClick r:id="{self.sheet.part.relate_to(link, RELATIONSHIP_TYPE.HYPERLINK, is_external=True)}"/>'
        return f"<a:r><a:rPr {values} dirty=\"0\">{inside}</a:rPr><a:t>{escape(clean(text).replace(SOFT, ''))}</a:t></a:r>"

    def turned(self):
        """Text that isn't level: each line in a box that's turned as a whole."""
        for angle in {piece.angle for piece in self.layout.turned}:
            paper = self.layout.page.paper
            pieces = [piece for piece in self.layout.turned if piece.angle == angle]
            if angle % 90:
                lines = [[piece] for piece in pieces]  # shortcut: words, not whole lines. Join them when people need to edit slanted text
            else:
                laid = [lay_flat(piece, paper) for piece in pieces]
                flat = {id(lay): piece for lay, piece in zip(laid, pieces)}
                lines = [[flat[id(piece)] for piece in line.pieces] for line in lines_of(laid)]
            for real in lines:
                box = around(piece.box for piece in real)
                size = max(piece.style.size for piece in real)
                x, y = box.middle
                if angle % 90:
                    turn = math.radians(angle)
                    long = max(4, (box.width - size * abs(math.sin(turn))) / max(0.2, abs(math.cos(turn)))) if abs(math.cos(turn)) > 0.3 else (box.height - size * abs(math.cos(turn))) / abs(math.sin(turn))
                    high = size * 1.2
                else:
                    long, high = (box.height, box.width) if angle % 180 else (box.width, box.height)
                shape = self.sheet.shapes.add_textbox(*self.place(Box(x - long / 2, y - high / 2, x + long / 2, y + high / 2)))
                shape.rotation = angle
                looks = "".join(self.run((piece.style, piece.link, piece.raised, piece.underline, piece.strike, piece.marker), piece.text + " " * (piece.space and piece is not real[-1]), 0) for piece in real)
                old = shape._element.txBody
                old.getparent().replace(old, parse_xml(f'<p:txBody {SPACES}><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="ctr"/>{looks}</a:p></p:txBody>'))

    # Tables

    def table(self, block):
        xs, ys = block.xs, block.ys
        frame = self.sheet.shapes.add_table(len(ys) - 1, len(xs) - 1, *self.place(block.box))
        table = frame.table
        settings = table._tbl.tblPr
        for name in list(settings.attrib):
            del settings.attrib[name]
        settings.find("{http://schemas.openxmlformats.org/drawingml/2006/main}tableStyleId").text = PLAIN
        for column, (a, b) in zip(table.columns, zip(xs, xs[1:])):
            column.width = emu((b - a) * self.scale)
        for row, (a, b) in zip(table.rows, zip(ys, ys[1:])):
            row.height = emu((b - a) * self.scale)
        for cell in block.cells:
            made = table.cell(cell.row, cell.column)
            if cell.rows > 1 or cell.columns > 1:
                made.merge(table.cell(cell.row + cell.rows - 1, cell.column + cell.columns - 1))
        looks = {(cell.row + down, cell.column + across): cell for cell in block.cells for down in range(cell.rows) for across in range(cell.columns)}
        for r in range(len(ys) - 1):
            for c in range(len(xs) - 1):
                cell = looks.get((r, c))
                self.cell(table.cell(r, c)._tc, cell, bool(cell) and (cell.row, cell.column) == (r, c))

    def cell(self, made, cell, starts):
        texts = [block for block in cell.blocks if isinstance(block, Paragraph)] if starts else []
        rest = [block for block in cell.blocks if not isinstance(block, Paragraph)] if starts else []
        if rest:  # a cell can only hold text, so the rest goes on top
            loose = texts if any(isinstance(block, Table) for block in rest) else []
            texts = [] if loose else texts
            self.over.append(lambda: self.blocks([*rest, *loose]))
        margins, body = (0, 0, 0, 0), '<a:p><a:endParaRPr sz="100"/></a:p>'
        if texts:
            box = around(block.box for block in texts)
            align = {block.align for block in texts}
            whole = cell.box if cell.angle == 0 else Box(cell.box.x0, cell.box.y0, cell.box.x0 + cell.box.height, cell.box.y0 + cell.box.width)
            top = max(0, texts[0].lines[0].base - rise(texts[0]) - whole.y0)
            left, right = max(0, box.x0 - whole.x0), max(0, whole.x1 - box.x1)
            left = min(left, 5) if align != {"center"} and align != {"right"} else 0  # the rest is an indent: a wide margin would stretch the column
            right = right if "right" in align or "justify" in align else 0
            top = min(top, max(0, whole.height - sum(pitch_of(block) * len(block.lines) for block in texts)))
            left = max(0, min(left, whole.width - max(natural(line) for block in texts for line in block.lines) - 0.5))
            frame = Box(whole.x0 + left, whole.y0 + top, whole.x1 - right, whole.y1)
            margins = left, top, right, 0
            body = self.paragraphs(texts, frame)
        for old in list(made):
            made.remove(old)
        settings = " ".join(f'mar{side}="{emu(value * self.scale)}"' for side, value in zip("LTRB", margins))
        if cell and cell.angle:
            settings += f' vert="{"vert270" if cell.angle == 270 else "vert"}"'
        lines = ""
        for side, tag in (("left", "lnL"), ("right", "lnR"), ("top", "lnT"), ("bottom", "lnB")):
            if cell and side in cell.edges:
                color, width = cell.edges[side]
                lines += f'<a:{tag} w="{emu(max(0.25, width * self.scale))}"><a:solidFill><a:srgbClr val="{color}"/></a:solidFill></a:{tag}>'
        fill = f'<a:solidFill><a:srgbClr val="{cell.fill}"/></a:solidFill>' if cell and cell.fill else "<a:noFill/>"
        made.append(parse_xml(f"<a:txBody {SPACES}><a:bodyPr/><a:lstStyle/>{body}</a:txBody>"))
        made.append(parse_xml(f'<a:tcPr {SPACES} {settings} anchor="t">{lines}{fill}</a:tcPr>'))


def every(blocks):
    for block in blocks:
        yield block
        if isinstance(block, Table):
            for cell in block.cells:
                if block.beside or len(block.cells) == 1:
                    yield from every(cell.blocks)


def goes_on(above, block):
    """Whether a paragraph belongs in the same text box as the one above it."""
    if above.align != block.align and {above.align, block.align} != {"left", "justify"}:
        return False
    gap = block.box.y0 - above.box.y1
    if not -0.5 * block.size < gap < 1.3 * max(block.size, above.size) or max(block.size, above.size) > 1.6 * min(block.size, above.size):
        return False
    if block.align == "center":
        return abs(block.box.middle[0] - above.box.middle[0]) < 2
    return block.align != "right" or abs(block.box.x1 - above.box.x1) < 2


def crowded(table):
    """Whether rows are lower than their text, as when lists with different steps stand next to each other. PowerPoint would stretch them."""
    return any(table.ys[cell.row + cell.rows] - table.ys[cell.row] < 0.95 * sum(pitch_of(block) * len(block.lines) for block in cell.blocks if isinstance(block, Paragraph)) for cell in table.cells)


def apart(block):
    """A line with wide gaps in it, as separate texts, so that each stays in its place."""
    line = block.lines[0]
    starts = [n for n, piece in enumerate(line.pieces) if n and any(id(piece) == key for key, _, _ in block.tabs)]
    if len(block.lines) > 1 or not starts:
        return [block]
    parts = [line.pieces[a:b] for a, b in zip([0, *starts], [*starts, None])]
    boxes = [around(piece.box for piece in part) for part in parts]
    return [Paragraph([Line(part, box, line.base, line.size)], box, level=block.level) for part, box in zip(parts, boxes)]


def pitch_of(block):
    return max(block.pitch, 0.95 * block.size) if len(block.lines) > 1 else 1.17 * block.size


def rise(block):
    """From the top of the first line to where its letters stand."""
    return pitch_of(block) - 0.22 * block.size if len(block.lines) > 1 else 0.93 * block.size


def points(value):
    return max(0, round(value * 100))


def language(text):
    return "bn-BD" if re.search(r"[\u0980-\u09ff]", text) else "en-US"


def rgb(color):
    return RGBColor.from_string(color)

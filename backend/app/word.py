"""Writes a Word document from the pages that layout.py worked out."""

import io
import math
import re
import statistics
from collections import Counter
from dataclasses import dataclass

from docx import Document
from docx.enum.section import WD_ORIENTATION, WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.image.image import Image as StoredImage
from docx.opc.constants import RELATIONSHIP_TYPE
from docx.opc.packuri import PackURI
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.oxml.shape import CT_Inline
from docx.parts.image import ImagePart
from docx.shared import Emu, Pt
from docx.text.paragraph import Paragraph as WordParagraph
from PIL import Image

from .fonts import width
from .layout import BULLET, SOFT, Divider, Figure, Paragraph, Table, join, lines_of, marker_of, vocabulary
from .reader import Box, Piece, Rule, around
from .worker import counted

COMPLEX = re.compile(r"[\u0590-\u08ff\u0900-\u109f\u1780-\u17ff]")  # scripts for which Word keeps a second font and size

ALIGN = {"center": WD_ALIGN_PARAGRAPH.CENTER, "right": WD_ALIGN_PARAGRAPH.RIGHT, "justify": WD_ALIGN_PARAGRAPH.JUSTIFY}


def twips(points):
    return str(round(points * 20))


def node(name, **values):
    made = OxmlElement(name)
    for key, value in values.items():
        made.set(qn("w:" + key), str(value))
    return made


def tiny():
    settings = OxmlElement("w:rPr")
    settings.append(node("w:sz", val=2))
    return settings


class Writer:
    def __init__(self, title="", tight=1):
        """`tight`: how high lines get, as part of how high they were. A little less than 1 leaves room for lines that break earlier."""
        self.tight = tight
        self.document = Document()
        self.body = self.document.element.body
        properties = self.document.core_properties
        properties.author, properties.title, properties.comments = "", title[:200], ""
        self.pictures = self.bottom = 0
        self.stored = {}
        self.words = set()

    def write(self, pages, running=None):
        """`running`: what running_text() found, for each page."""
        self.words = vocabulary(pages)
        tops = [item.box.y0 for edge in running or [] for item in edge.top]
        rooms = [layout.page.height - item.box.y1 for layout, edge in zip(pages, running or []) for item in edge.bottom]
        self.edges = [max(5, min(places) - 1) if places else 20 for places in (tops, rooms)]  # how far the header and the footer are from the edge of the paper
        self.running, self.numbering, self.has = running, ("decimal", 1), set()
        self.styles(pages)
        self.margins(pages)
        self.now = None
        for number, layout in enumerate(counted(pages, "writing")):
            self.page(layout, number)
        last = self.body.sectPr.getprevious()
        if last is None or last.tag == qn("w:tbl"):
            self.spacer(self.body, 1)
        return self.document

    def styles(self, pages):
        styles = Counter()
        for layout in pages:
            for piece in layout.words:
                styles[piece.style.font, piece.style.size] += len(piece.text)
        self.font, self.size = styles.most_common(1)[0][0] if styles else ("Calibri", 11)
        self.size = min(self.size, 12)  # LibreOffice leaves room for text of this size under each picture
        normal = self.document.styles["Normal"]
        normal.font.name, normal.font.size = self.font, Pt(self.size)
        fonts = normal.element.rPr.rFonts
        for name in ("cs", "eastAsia"):
            fonts.set(qn("w:" + name), self.font)
        normal.element.rPr.append(node("w:szCs", val=round(self.size * 2)))
        normal.paragraph_format.space_after = Pt(0)
        for name in ("Heading 1", "Heading 2", "Heading 3", "List Bullet"):
            style = self.document.styles[name]
            for part in list(style.element.rPr) if style.element.rPr is not None else []:
                style.element.rPr.remove(part)
            style.paragraph_format.space_before = style.paragraph_format.space_after = Pt(0)
            for part in style.element.pPr.findall(qn("w:contextualSpacing")):
                style.element.pPr.remove(part)

    def margins(self, pages):
        """The same margins for all pages of one size, so that a page doesn't need settings of its own."""
        self.frames = {}
        for layout in pages:
            for band in layout.bands:
                key = round(layout.page.width), round(layout.page.height)
                self.frames.setdefault(key, []).append((band.box, band.columns[0][0], band.columns[-1][1], sum(len(column[2]) for column in band.columns)))
        for key, bands in self.frames.items():
            left, rights = Counter(), []
            for _, x0, x1, count in bands:
                left[round(x0)] += count
                rights += [x1] * count
            box = around(band[0] for band in bands)
            self.frames[key] = Box(left.most_common(1)[0][0], box.y0, sorted(rights)[int(0.9 * (len(rights) - 1))], box.y1)

    # Pages and columns

    def page(self, layout, number):
        page = layout.page
        frame = self.frames.get((round(page.width), round(page.height)), page.paper).cut(page.paper)
        self.layout, self.top = layout, frame.y0
        self.new_page = number > 0
        behind = [Figure(shape.box, shape.objects, "behind") for shape in layout.behind] + [item for item in layout.figures if item.kind == "behind"]
        self.waiting = [*behind, *({id(piece): turned_text(piece) for piece in layout.turned}.values())]
        for band in layout.bands or [None]:
            columns = [(frame.x0, frame.x1, [])] if band is None else band.columns
            # The outer edges stay the same all the way, because LibreOffice ignores other margins halfway down a page.
            edges = [frame.x0, *(column[0] for column in columns[1:]), frame.x1]
            columns = [(x0, x1, shift(column, x0, x1)) for column, x0, x1 in zip(columns, edges, [*(column[1] for column in columns[:-1]), frame.x1])]
            shape = [(round(a), round(b)) for a, b, _ in columns]
            wanted = (round(page.width), round(page.height), shape)
            starts = band is None or band is layout.bands[0]
            if starts and len(columns) > 1:
                self.top = band.box.y0  # LibreOffice leaves out a gap above columns, so the page itself starts lower
            turns = starts and self.running and (number == 0 or self.running[number].key != self.running[number - 1].key)  # other headers or numbers from here
            if wanted != self.now or turns or (starts and abs(self.top - self.first_top) > 1):
                if not starts:
                    if band.box.y0 - self.top > 1:  # before the columns, so that they start at the same height
                        self.spacer(self.body, band.box.y0 - self.top)
                    self.top = max(self.top, band.box.y0)
                section = self.section(page, frame, columns)
                if turns:
                    self.edge(section, self.running[number], page, number)
                self.now = wanted
            start = self.top
            lowest = start
            for index, (x0, x1, blocks) in enumerate(columns):
                self.new_column, self.top = index > 0, start
                self.blocks(self.body, blocks, x0, x1)
                lowest = max(lowest, self.top)
            self.top = lowest
        if self.new_page or self.waiting:
            self.spacer(self.body, 1)

    def section(self, page, frame, columns):
        if self.now is not None:
            section = self.document.add_section(WD_SECTION.NEW_PAGE if self.new_page else WD_SECTION.CONTINUOUS)
            self.tuck()
            for numbers in section._sectPr.findall(qn("w:pgNumType")):  # it's a copy of the one before, but goes on counting
                numbers.attrib.pop(qn("w:start"), None)
        else:
            section = self.document.sections[0]
        if self.new_page or self.now is None:
            self.first_top = self.top
        self.new_page = False
        section.page_width, section.page_height = Pt(page.width), Pt(page.height)
        section.orientation = WD_ORIENTATION.LANDSCAPE if page.width > page.height else WD_ORIENTATION.PORTRAIT
        section.left_margin, section.right_margin = Pt(max(0, frame.x0)), Pt(max(0, page.width - frame.x1 - 1))
        # Some room below, so that a font that's a little taller doesn't push the last line to a new page.
        section.bottom_margin = Pt(max(0, 0.35 * (page.height - frame.y1)))
        section.top_margin = Pt(max(0, self.first_top))
        section.header_distance, section.footer_distance = Pt(self.edges[0]), Pt(self.edges[1])
        cols = section._sectPr.find(qn("w:cols"))
        for old in list(cols):
            cols.remove(old)
        cols.set(qn("w:num"), str(len(columns)))
        cols.set(qn("w:equalWidth"), "1" if len(columns) == 1 else "0")
        if len(columns) > 1:
            for here, following in zip(columns, [*columns[1:], None]):
                cols.append(node("w:col", w=twips(here[1] - here[0] + 0.5), space=twips(following[0] - here[1] - 0.5 if following else 0)))
        return section

    def tuck(self):
        """python-docx makes an empty paragraph for each section. Its settings can live in the paragraph before."""
        mark = self.body.sectPr.getprevious()
        before = mark.getprevious()
        if before is not None and before.tag == qn("w:p") and before.find(qn("w:r")) is not None and (before.pPr is None or before.pPr.find(qn("w:sectPr")) is None):
            before.get_or_add_pPr().append(mark.pPr.find(qn("w:sectPr")))
            self.body.remove(mark)
        else:
            self.spacing(WordParagraph(mark, self.document), 0, 1)

    # Blocks

    def blocks(self, parent, blocks, x0, x1):
        for block in blocks:
            if isinstance(block, Paragraph):
                self.paragraph(parent, block, x0, x1)
            elif isinstance(block, Table):
                self.table(parent, block, x0)
            elif isinstance(block, Divider):
                self.divider(parent, block, x0, x1)
            elif block.place == "float":
                self.waiting.append(block)
            elif block.kind != "behind":
                self.figure(parent, block, x0, x1)

    def add(self, parent):
        """A new paragraph at the end of the body or a cell, on a new page or column when it's time for one."""
        made = OxmlElement("w:p")
        if parent is self.body:
            parent.sectPr.addprevious(made)
        else:
            parent.append(made)
        paragraph = WordParagraph(made, self.document._body)
        if parent is self.body:
            if self.new_page:
                paragraph.paragraph_format.page_break_before = True
                self.new_page = False
            if self.new_column:  # in a paragraph of its own, because Word and LibreOffice disagree about the space above the text after it
                self.new_column = False
                paragraph.add_run().add_break(WD_BREAK.COLUMN)
                self.spacing(paragraph, 0, 1)
                return self.add(parent)
            for item in self.waiting:
                self.anchor(paragraph, item)
            self.waiting = []
        return paragraph

    def spacing(self, paragraph, before, line, exact=True):
        paragraph.paragraph_format.space_before = Pt(round(max(0, before), 1))
        if exact:
            paragraph.paragraph_format.line_spacing = Pt(round(max(1, line), 1))
            if line < 4:
                paragraph._p.get_or_add_pPr().append(tiny())

    def spacer(self, parent, height):
        self.spacing(self.add(parent), 0, height)

    def paragraph(self, parent, block, x0, x1, base=None):
        paragraph = self.add(parent)
        pitch = max(block.pitch, 0.95 * block.size)
        first, last = block.lines[0], block.lines[-1]
        top = first.base - 0.8 * pitch
        self.spacing(paragraph, top - self.top, pitch * self.tight)
        if any(piece.figure and piece.figure.box.height > 0.8 * pitch for line in block.lines for piece in line.pieces):
            paragraph.paragraph_format.line_spacing_rule = WD_LINE_SPACING.AT_LEAST  # or the picture would be cut off
        self.top = max(top, self.top) + pitch * len(block.lines)
        self.top = max(self.top, last.base + 0.2 * pitch) if len(block.lines) > 1 else self.top
        shape = paragraph.paragraph_format
        lead = marker_of(first) if block.first < 0 else 0
        bullet = lead and BULLET.match(first.pieces[0].text)
        if block.level:
            paragraph.style = self.document.styles[f"Heading {block.level}"]
        elif bullet:
            paragraph.style = self.document.styles["List Bullet"]
        if block.align != "left":
            shape.alignment = ALIGN[block.align]
        elif len(block.lines) == 1 and block.indent > 0 and (wide := natural(first)):  # not so far in that the line would break
            block.indent = max(0, min(block.indent, x1 - x0 - block.first - wide - 0.7))
        if block.indent or bullet:
            shape.left_indent = Pt(round(block.indent, 1))
        if block.first or bullet:
            shape.first_line_indent = Pt(round(block.first, 1))
        if block.right:
            shape.right_indent = Pt(round(block.right, 1))
        stops = {}
        dots = dotted(block)
        for key, place, side in block.tabs:
            stops[key] = True
            if dots and side == "right":  # its words started where the dots did; now they start after a tab
                place, side = next(piece.box.x0 for piece in first.pieces if id(piece) == key) - first.box.x0 + block.indent + block.first, "left"
            shape.tab_stops.add_tab_stop(Pt(round(place, 1)), WD_TAB_ALIGNMENT.RIGHT if side == "right" else WD_TAB_ALIGNMENT.LEFT)
        if lead and not bullet and block.indent > 0:
            stops[id(first.pieces[1])] = True
            shape.tab_stops.add_tab_stop(Pt(round(block.indent, 1)))
        for piece in dots:  # dots up to a page number: a tab stop with dots before it
            stops[id(piece)] = True
            shape.tab_stops.add_tab_stop(Pt(round(min(x1 - x0, first.box.x1 - first.box.x0 + block.indent + block.first), 1)), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)
        self.text(paragraph, block, x1 - x0 - block.right, stops, skip=1 if bullet else 0)

    def text(self, paragraph, block, wide, stops=(), skip=0):
        runs = []  # [look, text]
        for number, line in enumerate(block.lines):
            pieces = line.pieces[skip:] if number == 0 else line.pieces
            for index, piece in enumerate(pieces):
                if piece.figure:
                    runs.append([piece, " " * piece.space])
                    continue
                look = (piece.style._replace(size=line.size if piece.raised else piece.style.size), piece.link, piece.raised, piece.underline, piece.strike, piece.marker)
                text = piece.text + (" " if piece.space and index < len(pieces) - 1 else "")
                if id(piece) in stops:
                    if runs:
                        runs[-1][1] = runs[-1][1].rstrip(" ")
                    text = "\t" + text
                if index == len(pieces) - 1 and number < len(block.lines) - 1:
                    text = join(text, block.lines[number + 1].pieces[0].text, self.words)
                if runs and runs[-1][0] == look:
                    runs[-1][1] += text
                else:
                    runs.append([look, text])
        tighter = fit(block, wide)
        for look, text in runs:
            if isinstance(look, Piece):
                self.draw(paragraph, look.figure)
                if text:
                    paragraph.add_run(text)
            elif text:
                self.run(paragraph, look, text, tighter)

    def run(self, paragraph, look, text, tighter=0):
        style, link, raised, underline, strike, marker = look
        run = paragraph.add_run()
        for part in re.split(f"([\t{SOFT}])", clean(text)):
            if part in ("\t", SOFT):
                run._r.append(OxmlElement("w:tab" if part == "\t" else "w:softHyphen"))
            elif part:
                run.add_text(part)
        font = run.font
        if style.font != self.font:
            font.name = style.font
            for name in ("cs", "eastAsia"):
                run._r.rPr.rFonts.set(qn("w:" + name), style.font)
        if style.bold:
            font.bold = True
        if style.italic:
            font.italic = True
        if strike:
            font.strike = True
        if style.color != "000000":
            run._r.get_or_add_rPr().append(node("w:color", val=style.color))
        if style.size != self.size:
            font.size = Pt(style.size)
        if COMPLEX.search(text):  # the same again, for the way Word treats Bangla, Hindi and Arabic
            font.cs_bold, font.cs_italic = style.bold or None, style.italic or None
            if style.size != self.size:
                run._r.get_or_add_rPr().append(node("w:szCs", val=round(style.size * 2)))
        if underline:
            font.underline = True
        if marker:
            run._r.get_or_add_rPr().append(node("w:shd", val="clear", color="auto", fill=marker))
        if tighter:
            run._r.get_or_add_rPr().append(node("w:spacing", val=tighter))
        if raised:
            run._r.get_or_add_rPr().append(node("w:vertAlign", val="superscript" if raised > 0 else "subscript"))
        order(run._r)
        if link:
            address = self.document.part.relate_to(link, RELATIONSHIP_TYPE.HYPERLINK, is_external=True)
            holder = OxmlElement("w:hyperlink")
            holder.set(qn("r:id"), address)
            run._r.addprevious(holder)
            holder.append(run._r)

    def divider(self, parent, block, x0, x1):
        gap = max(1, block.box.middle[1] - self.top)
        paragraph = self.add(parent)
        self.spacing(paragraph, 0, gap)
        self.top += gap
        self.line(paragraph, block, x0, x1)

    def line(self, paragraph, block, x0, x1):
        paragraph.paragraph_format.left_indent = Pt(max(0, round(block.box.x0 - x0, 1)))
        paragraph.paragraph_format.right_indent = Pt(max(0, round(x1 - block.box.x1, 1)))
        lines = OxmlElement("w:pBdr")
        lines.append(node("w:bottom", val="single", sz=max(2, min(48, round(block.width * 8))), space=0, color=block.color))
        paragraph._p.pPr.append(lines)
        order(paragraph._p, PARAGRAPH_ORDER, "w:pPr")

    # Tables

    def table(self, parent, block, x0):
        gap = block.box.y0 - self.top
        before = parent.sectPr.getprevious() if parent is self.body else parent[-1] if len(parent) else None
        if gap > 1.5 or (parent is self.body and (self.new_page or self.new_column or self.waiting)) or (before is not None and before.tag == qn("w:tbl")):
            self.spacer(parent, max(1, gap))
            self.top += max(1, gap)
        xs, ys = block.xs, block.ys
        lefts = [item.indent for cell in block.cells for item in cell.blocks if isinstance(item, Paragraph) and item.align in ("left", "justify")]
        edge = max(0, min(5.4, *lefts)) if lefts else 0
        table = parse_xml(
            f'<w:tbl {nsdecls("w")}><w:tblPr><w:tblW w:w="{twips(xs[-1] - xs[0])}" w:type="dxa"/><w:tblInd w:w="{twips(block.box.x0 - x0)}" w:type="dxa"/><w:tblLayout w:type="fixed"/>'
            f'<w:tblCellMar><w:left w:w="{twips(edge)}" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid/></w:tbl>'
        )
        grid = table.find(qn("w:tblGrid"))
        for a, b in zip(xs, xs[1:]):
            grid.append(node("w:gridCol", w=twips(b - a)))
        places = {(cell.row + down, cell.column): (cell, down) for cell in block.cells for down in range(cell.rows)}
        for r in range(len(ys) - 1):
            row = OxmlElement("w:tr")
            settings = OxmlElement("w:trPr")
            if ys[r + 1] - ys[r] < 250:
                settings.append(node("w:cantSplit"))
            turned = any(cell.angle and cell.row <= r < cell.row + cell.rows for cell in block.cells)  # its text needs a height to fill
            line = max((cell.edges["top"][1] for cell in block.cells if cell.row == r and "top" in cell.edges), default=0)  # comes on top of the row's height
            settings.append(node("w:trHeight", val=twips(max(1, (ys[r + 1] - ys[r]) * self.tight - max(0.5, line))), hRule="exact" if turned else "atLeast"))
            row.append(settings)
            c = 0
            while c < len(xs) - 1:
                cell, down = places.get((r, c), (None, 0))
                row.append(self.cell(cell, down, xs, ys, c, edge))
                c += cell.columns if cell else 1
            table.append(row)
        if parent is self.body:
            parent.sectPr.addprevious(table)
        else:
            parent.append(table)
        self.top = max(self.top, block.box.y0) + block.box.height

    def cell(self, cell, down, xs, ys, column, edge):
        made, settings = OxmlElement("w:tc"), OxmlElement("w:tcPr")
        made.append(settings)
        wide = xs[column + (cell.columns if cell else 1)] - xs[column]
        settings.append(node("w:tcW", w=twips(wide), type="dxa"))
        if cell and cell.columns > 1:
            settings.append(node("w:gridSpan", val=cell.columns))
        if cell and cell.rows > 1:
            settings.append(node("w:vMerge", val="continue" if down else "restart"))
        if cell and cell.edges:
            lines = OxmlElement("w:tcBorders")
            for side in ("top", "left", "bottom", "right"):
                if side in cell.edges:
                    color, width = cell.edges[side]
                    lines.append(node("w:" + side, val="single", sz=max(2, min(48, round(width * 8))), space=0, color=color))
            settings.append(lines)
        if cell and cell.fill:
            settings.append(node("w:shd", val="clear", color="auto", fill=cell.fill))
        if cell and cell.angle:
            settings.append(node("w:textDirection", val="btLr" if cell.angle == 270 else "tbRl"))
        if cell and not down and cell.blocks:
            kept, held = self.top, self.bottom
            self.top, self.bottom = cell.box.y0, cell.box.y1
            for block in cell.blocks:
                if isinstance(block, Paragraph) and block.align in ("left", "justify"):
                    block.indent = max(0, block.indent - edge)
            if cell.angle:
                self.top = min(block.box.y0 for block in cell.blocks) - 1
            line = cell.edges["right"][1] if "right" in cell.edges else 0  # which takes some of the room
            self.blocks(made, cell.blocks, cell.box.x0 + (edge if cell.angle == 0 else 0), cell.box.x1 - line)
            self.top, self.bottom = kept, held
        if made[-1].tag != qn("w:p"):
            kept = self.top
            self.spacer(made, 1)
            self.top = kept
        return made

    # Pictures

    def figure(self, parent, block, x0, x1):
        paragraph = self.add(parent)
        self.spacing(paragraph, block.box.y0 - self.top, 0, exact=False)
        paragraph.paragraph_format.line_spacing = 1
        paragraph._p.pPr.append(tiny())
        width = min(block.box.width, x1 - x0) if parent is not self.body else block.box.width
        if parent.tag == qn("w:tc"):  # or its row would grow
            width = min(width, block.box.width * self.tight * max(0.5, (self.bottom - max(self.top, block.box.y0) - 2) / block.box.height))
        paragraph.paragraph_format.left_indent = Pt(round(max(0, block.box.x0 - x0), 1))
        self.draw(paragraph, block, width / block.box.width)
        self.top = max(self.top, block.box.y0) + block.box.height * width / block.box.width

    def draw(self, paragraph, block, scale=1):
        run = paragraph.add_run()
        run.font.size = Pt(1)  # or Word leaves room under the picture for letters
        data = picture_of(self.layout.page, block)
        self.pictures += 1
        # Not run.add_picture(), which goes through all earlier pictures each time. With 500 of them that took minutes in a browser.
        if not (stored := self.stored.get(data)):
            image = StoredImage.from_blob(data)
            stored = self.stored[data] = ImagePart.from_image(image, PackURI(f"/word/media/image{len(self.stored) + 1}.{image.ext}"))
        inline = CT_Inline.new_pic_inline(self.pictures, paragraph.part.relate_to(stored, RELATIONSHIP_TYPE.IMAGE), stored.image.filename, Pt(block.box.width * scale), Pt(block.box.height * scale))
        run._r.add_drawing(inline)
        for side in "TBLR":
            inline.set("dist" + side, "0")  # LibreOffice adds a margin when these are missing
        return inline

    def anchor(self, paragraph, item):
        """A picture at its own place on the page, with the text beside it or on top of it."""
        inline = self.draw(paragraph, item)
        behind = item.kind == "behind"
        around_ = "<wp:wrapNone/>" if behind else '<wp:wrapSquare wrapText="bothSides"/>'
        x, y = Emu(Pt(item.box.x0)), Emu(Pt(item.box.y0))
        holder = parse_xml(
            f'<wp:anchor {nsdecls("wp", "a", "r")} distT="0" distB="0" distL="90000" distR="90000" simplePos="0" relativeHeight="{self.pictures}" behindDoc="{int(behind)}" locked="0" layoutInCell="1" allowOverlap="1">'
            f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>{x}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>{y}</wp:posOffset></wp:positionV>'
            f'<wp:extent cx="{inline.extent.cx}" cy="{inline.extent.cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>{around_}</wp:anchor>'
        )
        for part in list(inline)[1:]:
            holder.append(part)
        inline.getparent().replace(inline, holder)

    # Headers and footers

    def edge(self, section, edge, page, number):
        """Writes the header and the footer that this section begins with, and says how its pages are numbered."""
        if edge.number:
            style, value = edge.number
            for old in section._sectPr.findall(qn("w:pgNumType")):
                section._sectPr.remove(old)
            numbers = node("w:pgNumType", **({} if style == "decimal" else {"fmt": style}), **({} if self.numbering == (style, value - number) else {"start": max(0, value)}))
            section._sectPr.insert_element_before(numbers, "w:cols", "w:titlePg", "w:docGrid")
            self.numbering = style, value - number
        left, right = section.left_margin / Pt(1), page.width - section.right_margin / Pt(1)
        for place, items in (("header", edge.top), ("footer", edge.bottom)):
            if not items and place not in self.has:  # an empty one takes room too
                continue
            self.has.add(place)
            target = getattr(section, place)
            target.is_linked_to_previous = False
            for old in list(target.paragraphs):
                old._p.getparent().remove(old._p)
            below = None
            for item in items:
                paragraph = target.add_paragraph()
                paragraph.style = self.document.styles["Normal"]
                if isinstance(item, Rule):
                    self.spacing(paragraph, 0, 1 if below is None else max(1, min(20, item.box.y0 - below)))
                    self.line(paragraph, item, left, right)
                    below = item.box.y1
                    continue
                if below is not None:
                    paragraph.paragraph_format.space_before = Pt(max(0, min(20, item.lines[0].base - 0.9 * item.lines[0].size - below)))
                below = item.lines[0].base + 0.25 * item.lines[0].size
                self.row(paragraph, item, left, page)
            if not items:
                self.spacing(target.add_paragraph(), 0, 1)

    def row(self, paragraph, item, left, page):
        lines = item.lines
        middle = len(lines) == 1 and abs(lines[0].box.middle[0] - page.width / 2) < 0.02 * page.width
        if middle:
            paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        for line in lines:
            if not middle:
                right = line.box.middle[0] > 0.6 * page.width
                paragraph.paragraph_format.tab_stops.add_tab_stop(Pt(max(1, (line.box.x1 if right else line.box.x0) - left)), WD_TAB_ALIGNMENT.RIGHT if right else WD_TAB_ALIGNMENT.LEFT)
                if line.box.x0 - left > 3:
                    paragraph.add_run("\t")
            for piece in line.pieces:
                look = (piece.style, "", 0, piece.underline, False, "")
                text = piece.text + " " * piece.space
                if not item.number or piece is not item.number[0]:
                    self.run(paragraph, look, text)
                    continue
                _, start, end = item.number
                for part in (text[:start], None, text[end:]):
                    if part is None:
                        self.run(paragraph, look, "0")
                        field = OxmlElement("w:fldSimple")
                        field.set(qn("w:instr"), "PAGE")
                        last = paragraph._p[-1]
                        last.addprevious(field)
                        field.append(last)
                    elif part:
                        self.run(paragraph, look, part)


RUN_ORDER = "rStyle rFonts b bCs i iCs caps smallCaps strike dstrike vanish color spacing w kern position sz szCs highlight u effect bdr shd vertAlign rtl cs lang".split()
PARAGRAPH_ORDER = "pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs spacing ind contextualSpacing jc textDirection textAlignment outlineLvl rPr sectPr".split()


def order(element, names=RUN_ORDER, holder="w:rPr"):
    """Word refuses a file whose settings come in another order."""
    settings = element.find(qn(holder))
    if settings is not None:
        settings[:] = sorted(settings, key=lambda part: names.index(part.tag.split("}")[1]) if part.tag.split("}")[1] in names else 99)


def fit(block, room):
    """How much closer or wider to set the letters, in twentieths of a point, so that lines end where they did."""
    if block.tabs:
        return 0
    steps, most = [], []
    for line in block.lines:
        wide = natural(line)
        if not wide:
            return 0
        letters = sum(len(piece.text) + piece.space for piece in line.pieces)
        start = block.indent + (block.first if line is block.lines[0] else 0)
        steps.append((line.box.width - wide) / letters * 20)
        most.append((room - start - wide - 0.5) / letters * 20)
    step = min(statistics.median(steps[:-1]) if len(steps) > 1 else 0, *most)
    return max(-14, min(20, math.floor(step))) if step < -0.05 or step > 1 else 0


def natural(line):
    """How wide a line gets with ordinary spacing, or 0 when that can't be measured."""
    parts = [piece.box.width if piece.figure else width(piece.style, piece.text + " " * (piece.space and piece is not line.pieces[-1])) for piece in line.pieces]
    return sum(parts) if None not in parts else 0


def clean(text):
    return re.sub(r"[\x00-\x08\x0b-\x1f\ufffc\ufffe\uffff]", "", text)


def shift(column, left, right):
    """Moves positions from the edge of what's on this page to the edge that all pages share."""
    x0, x1, blocks = column
    for block in blocks:
        if isinstance(block, Paragraph):
            if block.align in ("left", "justify"):
                block.indent += x0 - left
            if block.align != "left" or block.right:
                block.right += right - x1
            block.tabs = [(key, place + x0 - left, side) for key, place, side in block.tabs]
            if block.align == "center":
                block.indent += max(0, (x0 - left) - (right - x1))
                block.right = max(0, (right - x1) - (x0 - left))
    return blocks


def dotted(block):
    """Takes the dots out of a line of a table of contents. Returns the piece that comes after them."""
    line = block.lines[0]
    if len(block.lines) > 1 or block.tabs and len(block.tabs) > 2:
        return []
    text, places = "", []
    for piece in line.pieces:
        places.append(len(text))
        text += piece.text + " " * piece.space
    found = re.fullmatch(r"(.*?\w.*?)\s*(?:[.·…]\s*){6,}(\S{1,8})", text.rstrip())
    if not found:
        return []
    last = next((piece for piece, place in zip(line.pieces, places) if place == found.start(2)), None)
    if not last:
        return []
    kept = []
    for piece, place in zip(line.pieces, places):
        if place < found.end(1):
            piece.text, piece.space = piece.text[: found.end(1) - place], piece.space and place + len(piece.text) < found.end(1)
            kept.append(piece)
        elif place >= found.start(2):
            kept.append(piece)
    line.pieces[:] = kept
    block.tabs = [stop for stop in block.tabs if stop[0] != id(last)]
    block.align = "left"
    return [last]


def turned_text(piece):
    return Figure(piece.box, None, "behind")


def picture_of(page, block, clear=False):
    """A picture of part of a page, as small as it can be without looking worse."""
    dpi = 200
    if block.kind == "image" and block.objects:
        dpi = min(300, max(72, max(sharpness(page.everything[number][0], block.box) for number in block.objects)))
    picture = page.picture(block.box, block.objects, dpi, clear=clear or block.kind == "behind")
    if picture.mode == "RGBA" and picture.getextrema()[3][0] == 255:
        picture = picture.convert("RGB")
    best = io.BytesIO()
    if picture.mode == "RGB" and picture.width * picture.height > 65_536 and not picture.resize((256, 256), Image.Resampling.NEAREST).getcolors(8192):  # thousands of colors: a photo
        picture.save(best, "JPEG", quality=88)
        return best.getvalue()
    picture.save(best, "PNG", optimize=picture.width * picture.height < 1_000_000)
    if picture.mode == "RGB" and best.tell() > 60_000:
        photo = io.BytesIO()
        picture.save(photo, "JPEG", quality=88)
        if photo.tell() < 0.5 * best.tell():
            best = photo
    return best.getvalue()


def sharpness(thing, box):
    import ctypes

    import pypdfium2.raw as pdfium

    if pdfium.FPDFPageObj_GetType(thing) != pdfium.FPDF_PAGEOBJ_IMAGE:
        return 200
    width, height = ctypes.c_uint(), ctypes.c_uint()
    pdfium.FPDFImageObj_GetImagePixelSize(thing, width, height)
    return 72 * max(width.value / max(box.width, 1), height.value / max(box.height, 1))


ROMAN = r"(?:xl|l?x{0,3})(?:ix|iv|v?i{0,3})"
COUNTER = re.compile(rf"\d+|(?<!\w)(?=[ivxl]){ROMAN}(?!\w)")


@dataclass(slots=True, eq=False)
class Row:
    """A line of text in a header or footer."""

    lines: list
    box: Box
    text: str
    number: tuple = None  # the piece with the page number, and where in it that begins and ends


@dataclass(slots=True)
class Edge:
    """What one page has as its header and footer, from top to bottom, and how it's numbered."""

    top: list
    bottom: list
    number: tuple = None  # Word's name for the style, and the number itself
    key: tuple = None  # the same for pages that can share a section


def value_of(text):
    """The style and the value of a page number."""
    if text.isdigit():
        return "decimal", int(text)
    worth = [{"i": 1, "v": 5, "x": 10, "l": 50}[letter] for letter in text]
    return "lowerRoman", sum(-a if a < b else a for a, b in zip(worth, [*worth[1:], 0]))


def running_text(pages):
    """Finds what's repeated at the top and bottom of the pages, such as a title, a line and page numbers.
    Returns an Edge for each page, or None, and what to leave out of the text of each page."""
    if len(pages) < 3:
        return None, {}
    often = lambda places: len(others := [n for n in places if n > 0]) >= 2 and len(others) >= 0.75 * (len(pages) - 1)
    rows, lines = {}, {}
    for index, page in enumerate(pages):
        for place, inside in (("top", lambda box: box.y1 < 0.11 * page.height), ("bottom", lambda box: box.y0 > 0.89 * page.height)):
            found = {}
            for line in lines_of([piece for piece in page.pieces if piece.angle == 0 and inside(piece.box)]):
                found.setdefault(round(line.base), []).append(line)
            for base, parts in found.items():
                parts.sort(key=lambda line: line.box.x0)
                text = "|".join(piece.text for line in parts for piece in line.pieces)
                rows.setdefault((place, round(base / 4), COUNTER.sub("#", text)), {})[index] = Row(parts, around(line.box for line in parts), text)
            for rule in page.rules:
                box = rule.box
                if inside(box) and box.width > 0.2 * page.width and box.height <= 3 and not any(other.box.height > 3 and other.box.y0 - 1 < box.y0 < other.box.y1 + 1 for other in page.rules):
                    lines.setdefault((place, round(box.y0 / 2), round(box.x0 / 4), round(box.x1 / 4)), {})[index] = rule
    common, numbers = {}, {}
    for key, places in rows.items():
        if not often(places):
            continue
        counts = {i: [(piece, m.start(), m.end(), *value_of(m[0])) for line in row.lines for piece in line.pieces for m in COUNTER.finditer(piece.text)] for i, row in places.items()}
        if len({len(here) for here in counts.values()}) > 1:
            continue
        changes = [k for k, here in enumerate(zip(*counts.values())) if len({count[3:] for count in here}) > 1]
        if len(changes) > 1:
            continue
        if changes:  # it has to be the page number, which can begin again, but not often
            found = {i: counts[i][changes[0]] for i in sorted(places)}
            steps = [(style, value - i) for i, (*_, style, value) in found.items()]
            if sum(a != b for a, b in zip(steps, steps[1:])) > len(places) // 4:
                continue
            for i, (*where, style, value) in found.items():
                places[i].number, numbers[i] = where, (style, value)
        common[key] = places
    if not common:
        return None, {}
    near = lambda key: any(place == key[0] and abs(4 * base - 2 * key[1]) < 24 for place, base, _ in common)
    lines = {key: places for key, places in lines.items() if often(places) and near(key)}
    edges, taken = [], {}
    for index in range(len(pages)):
        edge = Edge([], [], numbers.get(index))
        same = []
        for key, places in rows.items():
            instead = key not in common and any(place == key[0] and abs(base - key[1]) < 2 and index not in others for (place, base, _), others in common.items())
            if index in places and (key in common or instead):  # also what a page has in place of what the others have there
                getattr(edge, key[0]).append(places[index])
                same.append((key[0], key[1], places[index].text if instead else key[2]))
                taken.setdefault(index, set()).update(piece for line in places[index].lines for piece in line.pieces)
        for key, places in lines.items():
            if index in places:
                getattr(edge, key[0]).append(places[index])
                same.append(key)
                taken.setdefault(index, set()).add(places[index])
        for items in (edge.top, edge.bottom):
            items.sort(key=lambda item: item.box.y0)
        edge.key = tuple(sorted(map(str, same))), edge.number and (edge.number[0], edge.number[1] - index)
        edges.append(edge)
    return edges, taken

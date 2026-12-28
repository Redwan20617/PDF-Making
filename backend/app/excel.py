"""Writes an Excel workbook from the pages that layout.py worked out: tables as cells, and numbers as numbers."""

import io
import re
from datetime import datetime

from openpyxl import Workbook
from openpyxl.drawing.image import Image as ExcelImage
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from .layout import SOFT, Figure, Paragraph, Table, join, vocabulary
from .word import clean, picture_of
from .worker import counted

LONGEST = 32_767  # letters that fit in one cell
ROWS = 1_048_576
BANGLA = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
MONEY = r"(?:[$€£¥₹৳₩₽]|US\$|Tk\.?|BDT|USD|EUR|Rs\.?|INR)"
AMOUNT = re.compile(rf"^(?P<open>\()?\s*(?P<before>{MONEY})?\s*(?P<minus>[-−–])?\s*(?P<money>{MONEY})?\s*(?P<number>\d+(?:,\d{{2,3}})*(?:\.\d+)?|\.\d+|\d{{1,3}}(?:\.\d{{3}})+,\d+)\s*(?P<percent>%)?\s*(?P<after>{MONEY})?\s*(?P<close>\))?$", re.I)
DATES = (("%Y-%m-%d", "yyyy-mm-dd"), ("%d-%b-%Y", "dd-mmm-yyyy"), ("%d %b %Y", "dd mmm yyyy"), ("%d %B %Y", "dd mmmm yyyy"), ("%B %d, %Y", "mmmm dd, yyyy"), ("%b %d, %Y", "mmm dd, yyyy"))


class NoTables(Exception):
    """There's no table on any of the pages."""


def value_of(text):
    """What a cell holds: a number or a date with the way it was written, or the text itself."""
    plain = text.strip()
    if len(plain) > 40 or not re.search(r"[\d০-৯]", plain):
        return text, None
    if number := number_of(plain):
        return number
    if re.search(r"\b\d{4}\b", plain):
        for pattern, shown in DATES:
            try:
                return datetime.strptime(plain, pattern), shown if re.match(r"0|\d\d|\D+(0|\d\d)", plain) else shown.replace("dd", "d")
            except ValueError:
                pass
    return text, None


def number_of(text):
    found = AMOUNT.match(text.translate(BANGLA))
    if not found or bool(found["open"]) != bool(found["close"]) or sum(bool(found[name]) for name in ("before", "money", "after")) > 1:
        return None
    digits = found["number"]
    if re.fullmatch(r"\d{1,3}(\.\d{3})+,\d+", digits):  # 1.234,50
        digits = digits.replace(".", "").replace(",", ".")
    whole, _, rest = digits.partition(".")
    groups = whole.split(",")
    if len(groups) > 1 and not (len(groups[-1]) == 3 and 0 < len(groups[0]) < 4 and all(len(group) == len(groups[1]) for group in groups[1:-1])):
        return None
    bare = whole.replace(",", "")
    if (len(bare) > 1 and bare[0] == "0") or len(bare + rest) > 15:  # phone and account numbers stay as they're written
        return None
    lakh = len(groups) > 2 and len(groups[1]) == 2  # 12,34,567
    value = float(f"{bare or 0}.{rest}") if rest else int(bare)
    ends = "." + "0" * len(rest) if rest else ""
    shown = ("#,##0" if len(groups) > 1 else "0") + ends
    if found["percent"]:
        value, shown = round(value / 100, 17), "0" + ends + "%"
    money = found["before"] or found["money"]
    before, after = f'"{money} "' if money and money[-1:].isalpha() or money and money.endswith(".") else f'"{money}"' if money else "", f'" {found["after"]}"' if found["after"] else ""
    if lakh:
        shown = rf"[>=10000000]{before}##\,##\,##\,##0{ends}{after};[>=100000]{before}##\,##\,##0{ends}{after};{before}##,##0{ends}{after}"
    elif found["open"]:
        shown = f"{before}{shown}{after}_);({before}{shown}{after})"
    else:
        shown = f"{before}{shown}{after}"
    if re.search("[০-৯]", text):  # shown in Bangla digits
        shown = ";".join(re.sub(r"^((\[>=\d+\])?)", r"\1[$-5000445]", part) for part in shown.split(";"))
    if found["minus"] or found["open"]:
        value = -value
    return value, shown


class Writer:
    def __init__(self, title="", tables_only=True, one_sheet=True):
        self.book = Workbook()
        self.book.properties.creator, self.book.properties.title = "", title[:200]
        self.book.remove(self.book.active)
        self.tables_only, self.one_sheet = tables_only, one_sheet
        self.tables = 0

    def write(self, pages, numbers):
        """`numbers` are the page numbers, for the names of the sheets."""
        self.words = vocabulary(pages)
        self.last = None
        for layout, number in zip(counted(pages, "writing"), numbers):
            if not self.one_sheet or not self.book.worksheets:
                self.sheet = self.book.create_sheet("Sheet1" if self.one_sheet else f"Page {number}")
                self.wide, self.row, self.last = {}, 1, None
                setup = self.sheet.page_setup
                setup.orientation, setup.fitToWidth, setup.fitToHeight = "landscape" if layout.page.width > layout.page.height else "portrait", 1, 0
                self.sheet.sheet_properties.pageSetUpPr.fitToPage = True
            self.layout = layout
            blocks = [block for band in layout.bands for column in band.columns for block in column[2]]
            before = self.row
            self.row = max(self.row, self.place(blocks, self.row, 1, top=True))
            if self.row > before:
                self.row += 1  # an empty row between pages
            if not self.one_sheet:
                self.widths()
                if self.row == before:
                    self.book.remove(self.sheet)
        if not self.book.worksheets or self.row == 1 and self.one_sheet:
            raise NoTables
        if self.one_sheet:
            self.widths()
        return self.book

    def widths(self):
        for column, wide in self.wide.items():
            self.sheet.column_dimensions[get_column_letter(column)].width = min(80, max(3, (wide * 96 / 72 - 5) / 7 + 1))

    def place(self, blocks, row, column, top=False):
        """Puts blocks under each other from this place, and returns the first free row."""
        for block in blocks:
            if row > ROWS - 5000:
                break
            if isinstance(block, Table):
                if grid(block):
                    row = self.table(block, row, column, top)
                else:
                    row = self.parts(block, row, column)
            elif self.tables_only:
                continue
            elif isinstance(block, Paragraph):
                row = self.paragraph(block, row, column)
            elif isinstance(block, Figure) and block.kind != "behind":
                row = self.figure(block, row, column)
        return row

    def parts(self, table, row, column):
        """Things that stand next to each other on the page, next to each other in the sheet."""
        only, self.tables_only = self.tables_only, self.tables_only and not (table.lines and len(table.cells) > 1)  # what's in a frame belongs to the table
        starts, columns = [column], len(table.xs) - 1
        for c in range(columns):  # each part starts after the widest one to its left
            most = max((size(cell.blocks, self.tables_only) for cell in table.cells if cell.column == c and cell.columns == 1 and cell.blocks), default=0)
            starts.append(starts[-1] + most + (most > 0))
        ends = {}
        for r in range(len(table.ys) - 1):
            for cell in table.cells:
                if cell.row == r and cell.blocks:
                    last = r + cell.rows
                    ends[last] = max(ends.get(last, row), self.place(cell.blocks, row, starts[cell.column]))
            row = max(row, ends.get(r + 1, row))
        self.tables_only = only
        return row

    def table(self, table, row, column, top):
        self.tables += 1
        cells = table.cells
        # A table that goes on from the page before: right under it, without the headings again.
        first = [self.text(cell) for cell in cells if cell.row == 0]
        if self.last and top and self.last[0] == row - 1 and len(self.last[1]) == len(table.xs) and all(abs(a - b) < 6 for a, b in zip(self.last[1], table.xs)):
            row -= 1
            if first == self.last[2] and len(table.ys) > 2 and all(cell.rows == 1 for cell in cells if cell.row == 0):
                cells = [cell for cell in cells if cell.row > 0]
                row -= 1
        elif self.sheet.max_row > 1 and row > 1 and self.sheet.cell(row - 1, column).value is not None:
            row += 1  # an empty row above a table
        for n, (a, b) in enumerate(zip(table.xs, table.xs[1:])):
            self.wide[column + n] = max(self.wide.get(column + n, 0), b - a)
        for cell in cells:
            self.cell(cell, row + cell.row, column + cell.column)
        end = row + len(table.ys) - 1
        self.last = (end, table.xs, first) if top else None
        return end

    def cell(self, cell, row, column):
        texts = [block for block in flat(cell.blocks) if isinstance(block, Paragraph)]
        made = self.sheet.cell(row, column)
        if texts:
            self.fill(made, self.text(cell), texts[0], wrap=len(texts) > 1 or len(texts[0].lines) > 1)
        behind = [figure for figure in self.layout.figures if figure.kind == "behind" and figure.box.cut(cell.box) == figure.box]
        for figure in [*(block for block in flat(cell.blocks) if isinstance(block, Figure) and block.kind != "behind"), *behind]:
            self.figure(figure, row, column)
        lines = {side: Side(style="thin" if width < 1.3 else "medium" if width < 2.3 else "thick", color=color) for side, (color, width) in cell.edges.items()}
        for down in range(cell.rows):
            for across in range(cell.columns):
                part = self.sheet.cell(row + down, column + across)
                if lines:
                    part.border = Border(**{side: line for side, line in lines.items() if (side != "top" or down == 0) and (side != "bottom" or down == cell.rows - 1) and (side != "left" or across == 0) and (side != "right" or across == cell.columns - 1)})
                if cell.fill:
                    part.fill = PatternFill("solid", fgColor=cell.fill)
        if cell.rows > 1 or cell.columns > 1:
            self.sheet.merge_cells(start_row=row, start_column=column, end_row=row + cell.rows - 1, end_column=column + cell.columns - 1)

    def fill(self, made, text, block, wrap=False):
        """Writes a text with the look of its first words."""
        value, shown = value_of(text)
        made.value = value
        if isinstance(value, str):
            made.data_type = "s"  # a text that starts with "=" is still a text, not a formula
            if value[:1] in "=+-@":
                made.quotePrefix = 1
        else:
            made.number_format = shown
        pieces = [piece for line in block.lines for piece in line.pieces]
        style = pieces[0].style
        link = pieces[0].link if len({piece.link for piece in pieces}) == 1 else ""
        if link and len(link) < 2000:
            made.hyperlink = link
        made.font = Font(name=style.font, size=style.size, bold=all(piece.style.bold for piece in pieces), italic=style.italic, color=style.color, underline="single" if pieces[0].underline or link else None, strike=pieces[0].strike or None)
        side = block.align if isinstance(value, str) and block.align in ("center", "right") else None
        made.alignment = Alignment(horizontal=side, vertical="center", wrap_text=wrap or None)

    def text(self, cell):
        lines = []
        for block in cell.blocks:
            if isinstance(block, Paragraph):
                lines.append(self.words_of(block))
            elif isinstance(block, Table):  # what stands next to each other stays on one line
                for r in range(len(block.ys) - 1):
                    lines.append(" ".join(filter(None, (self.text(inner) for inner in block.cells if inner.row == r))))
        return "\n".join(filter(None, lines))[:LONGEST]

    def words_of(self, block):
        text = ""
        for line, following in zip(block.lines, [*block.lines[1:], None]):
            text += join(line.text, following.pieces[0].text, self.words) if following else line.text
        return clean(text.replace(SOFT, "")).strip()

    def paragraph(self, block, row, column):
        stops = {key for key, _, _ in block.tabs}
        parts = [[]]
        for piece in (piece for line in block.lines for piece in line.pieces):
            if id(piece) in stops:
                parts.append([])
            parts[-1].append(piece)
        if len(parts) > 1:
            for n, pieces in enumerate(parts):
                line = type(block.lines[0])(pieces, block.box, 0, block.size)
                self.fill(self.sheet.cell(row, column + n), clean(line.text), Paragraph([line], block.box))
            return row + 1
        self.fill(self.sheet.cell(row, column), self.words_of(block)[:LONGEST], block, wrap=len(block.lines) > 1)
        if len(block.lines) > 1:  # a paragraph runs over several columns, as wide as it was
            self.sheet.merge_cells(start_row=row, start_column=column, end_row=row, end_column=column + spread(block) - 1)
            self.sheet.row_dimensions[row].height = min(400, len(block.lines) * max(block.pitch, 1.25 * block.size) + 4)
        return row + 1

    def figure(self, block, row, column):
        picture = ExcelImage(io.BytesIO(picture_of(self.layout.page, block)))
        picture.width, picture.height = block.box.width * 96 / 72, block.box.height * 96 / 72
        self.sheet.add_image(picture, f"{get_column_letter(column)}{row}")
        return row + int(block.box.height / 15) + 2


def flat(blocks):
    """Everything in a cell, with what's in tables inside it."""
    for block in blocks:
        if isinstance(block, Table):
            for cell in block.cells:
                yield from flat(cell.blocks)
        else:
            yield block


def grid(table):
    """Whether this is a real table, and not things that stand next to each other or in a frame."""
    if table.beside or len(table.cells) < 2:
        return False
    full = [cell for cell in table.cells if cell.blocks]
    return 4 * sum(isinstance(block, Table) and grid(block) and len(block.cells) >= 6 for cell in full for block in cell.blocks) < len(full)


def size(blocks, tables_only=False):
    """How many columns these blocks take."""
    most = 0
    for block in blocks:
        if isinstance(block, Table):
            if grid(block):
                most = max(most, len(block.xs) - 1)
            else:
                parts = [[wide for cell in block.cells if cell.row == r and cell.blocks and (wide := size(cell.blocks, tables_only))] for r in range(len(block.ys) - 1)]
                most = max(most, *(sum(row) + len(row) - 1 for row in parts))
        elif not tables_only:
            most = max(most, len(block.tabs) + 1, spread(block)) if isinstance(block, Paragraph) else max(most, 1)
    return most


def spread(block):
    """How many columns of the usual width a paragraph of more than one line takes."""
    return max(1, round(block.box.width / 48)) if len(block.lines) > 1 else 1

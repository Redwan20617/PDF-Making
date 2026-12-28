"""Works out what a page is made of: paragraphs, tables, pictures and columns, in the order a person reads them."""

import re
import statistics
from dataclasses import dataclass, field

from .reader import SPACE, Box, Page, Piece, Rule, Shape, around

SOFT = "\ue000"  # a hyphen that's only there because the line ended. Its own code is a letter in old Bangla fonts
PICTURE = "\ufffc"  # stands for a picture inside a line
ASIAN = re.compile(r"[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]")
BULLET = re.compile(r"^[•▪◦‣●○■□➢✓☐·*–-]$")
COUNT = re.compile(r"^[^A-Za-z\u0980-\u09e5]*[\d০-৯–—-][^A-Za-z\u0980-\u09e5]*[A-Za-z%]{0,2}$|^\(?(x|n/?a|unq)\)?$", re.I)  # what stands in a column of numbers
NUMBER = re.compile(r"^(\(?(\d{1,3}|[a-zA-Z]|[ivxIVX]{1,5}|[০-৯]{1,3}|[ক-হ])[.)]|\(\d{1,3}\)|\[\d{1,3}\]|(\d{1,2}\.){1,4}\d{1,2}\.?|§)$")


@dataclass(slots=True, eq=False)
class Line:
    """Pieces that stand on one line with no wide gap. `next` holds what follows after a wide gap."""

    pieces: list
    box: Box
    base: float
    size: float

    @property
    def text(self):
        return "".join(piece.text + " " * piece.space for piece in self.pieces).rstrip()


@dataclass(slots=True, eq=False)
class Paragraph:
    lines: list
    box: Box
    align: str = "left"
    indent: float = 0  # of all lines, from the left edge of the column
    first: float = 0  # of the first line, from the others
    right: float = 0  # from the right edge of the column
    pitch: float = 0  # from one line to the next
    level: int = 0  # 1 to 3 for headings
    tabs: list = field(default_factory=list)  # (position, "left" or "right") in a line with wide gaps

    @property
    def size(self):
        return max(line.size for line in self.lines)


@dataclass(slots=True, eq=False)
class Cell:
    row: int
    column: int
    rows: int = 1
    columns: int = 1
    box: Box = None
    blocks: list = field(default_factory=list)
    fill: str = ""
    edges: dict = field(default_factory=dict)  # "top", "left", "bottom", "right" → (color, width)
    angle: int = 0


@dataclass(slots=True, eq=False)
class Table:
    box: Box
    xs: list
    ys: list
    cells: list
    lines: bool = True  # whether it had lines or colors on the page
    beside: bool = False  # whether it's only here to put things next to each other


@dataclass(slots=True, eq=False)
class Figure:
    box: Box
    objects: list  # what to draw, as places in Page.everything, or None for everything there
    kind: str = "image"  # or "art", or "behind" for a drawing behind the text
    place: str = "flow"  # or "float", when text runs beside it


@dataclass(slots=True, eq=False)
class Divider:
    box: Box
    color: str
    width: float


@dataclass(slots=True, eq=False)
class Band:
    """A part of the page, from top to bottom, with one or more columns."""

    box: Box
    columns: list  # of (x0, x1, blocks)


class Layout:
    """One page, worked out."""

    def __init__(self, page: Page, without=(), slides=False):
        """`without`: words and lines to leave out, such as page numbers. `slides`: for PowerPoint, where words can stand on a drawing."""
        self.slides = slides
        self.page = page
        self.size = typical(page.pieces)
        pieces = [piece for piece in page.pieces if piece.text.strip() and piece not in without]
        self.behind, self.turned, self.posts = [], [], []
        rules, fills, art, images = self.sort(pieces, without)
        rules = self.decorate(pieces, rules, fills)
        tables, rules, art = self.find_tables(pieces, rules, fills, art, images)
        self.figures, dividers, pieces = self.find_figures(pieces, rules, art, images, tables)
        self.words = pieces
        written = set(map(id, [*pieces, *without]))
        page.pieces = [piece for piece in page.pieces if id(piece) in written]  # the others are part of a drawing now
        upright = [piece for piece in pieces if piece.angle == 0]
        self.turned = [piece for piece in pieces if piece.angle != 0]
        blocks = self.fill_tables(tables, upright, dividers)
        self.bands = self.flow(blocks, nested=False)

    @classmethod
    def picture(cls, page):
        """A page as one picture, for when its text can't be read."""
        layout = cls.__new__(cls)
        layout.page, layout.slides, layout.size = page, False, 10
        layout.words, layout.turned, layout.behind, layout.bands = [], [], [], []
        layout.figures = [Figure(page.paper, None, "behind")]
        return layout

    # Sorting what's drawn

    def sort(self, pieces, without):
        page = self.page.paper
        rules = tidy_rules([rule for rule in self.page.rules if rule not in without] + [Rule(s.box, s.color, min(s.box.width, s.box.height), s.objects) for s in self.page.shapes if s.kind == "fill" and max(s.box.width, s.box.height) <= 3])
        fills, art, images = [], [], []
        for shape in self.page.shapes:
            box = shape.box.cut(page)
            if box.width <= 0 or box.height <= 0:
                continue
            whole = box.width > 0.9 * page.width and box.height > 0.9 * page.height
            if shape.kind == "fill":
                if max(box.width, box.height) > 3 and shape.color != "FFFFFF" and not whole:
                    fills.append(shape)
                elif whole and shape.color != "FFFFFF":
                    self.behind.append(shape)
            elif whole and pieces:
                self.behind.append(shape)
            else:
                (images if shape.kind == "image" else art).append(shape)
        return rules, fills, art, images

    def decorate(self, pieces, rules, fills):
        """Finds underlined, struck and marked text, and takes the lines and colors that make it."""
        rows = sorted((piece for piece in pieces if piece.angle == 0), key=lambda piece: piece.base)
        left = []
        for rule in rules:
            box = rule.box
            if box.width <= box.height or rule.width > 3:
                left.append(rule)
                continue
            near = [p for p in rows if -0.45 * p.style.size < box.y0 - p.base < 0.32 * p.style.size and p.box.x1 > box.x0 + 0.5 and p.box.x0 < box.x1 - 0.5]
            hit = [p for p in near if p.box.middle[0] > box.x0 - 1 and p.box.middle[0] < box.x1 + 1]
            label = next((p for p in rows if -0.1 < (box.y0 - p.base) / p.style.size < 0.4 and -0.2 < (box.x0 - p.box.x1) / p.style.size < 1.5 and box.width > 2 * p.style.size), None)
            if not hit and label and not self.slides and not any(other is not rule and other.box.touches(Box(box.x0, box.y0, box.x0, box.y1), 2) for other in rules):  # a line to write on, such as "Name: ____"
                size = label.style.size
                pieces.append(Piece("_" * int(box.width / (0.556 * size)), Box(box.x0, label.base - 0.8 * size, box.x1, label.base + 0.2 * size), label.base, label.style._replace(bold=False, italic=False), space=True))
                continue
            # An underline is as long as its text. A line of a table goes further.
            if not hit:
                left.append(rule)
                continue
            before, after = min(p.box.x0 for p in hit) - box.x0, box.x1 - max(p.box.x1 for p in hit)
            if before > 3 or after > max(3, 0.4 * hit[0].style.size) or (max(abs(before), abs(after)) > 1 and crossed(rule, rules)):
                left.append(rule)
                continue
            for p in hit:
                if (box.y0 + box.y1) / 2 < p.base - 0.12 * p.style.size:
                    p.strike = True
                else:
                    p.underline = True
        for fill in list(fills):
            box = fill.box
            inside = [p for p in rows if box.holds(p.box.middle)]
            if not inside:
                turned = [p for p in pieces if p.angle in (90, 270) and box.holds(p.box.middle)]
                if turned and box.width <= 1.8 * max(p.style.size for p in turned):
                    fills.remove(fill)
                    for p in turned:
                        p.marker = fill.color
                continue
            if box.height > 1.8 * max(p.style.size for p in inside) or fill.color == "000000":
                continue
            if abs(min(p.box.x0 for p in inside) - box.x0) < 1.5 and box.x1 - max(p.box.x1 for p in inside) < 0.45 * inside[0].style.size:
                fills.remove(fill)
                for p in inside:
                    p.marker = fill.color
        return left

    # Tables

    def find_tables(self, pieces, rules, fills, art, images):
        edges = [edge for fill in fills if min(fill.box.width, fill.box.height) > 5 for edge in sides(fill)]
        level = [rule for rule in rules if rule.box.width >= rule.box.height] + [e for e in edges if e.box.width > e.box.height]
        plumb = [rule for rule in rules if rule.box.width < rule.box.height] + [e for e in edges if e.box.width <= e.box.height]
        groups = connect(level, plumb)
        tables, loose = [], []
        for group in groups:
            box = around(rule.box for rule in group)
            drawn = [shape for shape in art if box.touches(shape.box)]
            inside = [piece for piece in pieces if box.holds(piece.box.middle)]
            table = build(group, fills) if len(group) >= 3 else None
            if table and drawn:  # lines with drawings across them are a chart, not a table
                over = [shape.box.cut(box) for shape in drawn if not any(cell.box.holds((shape.box.x0, shape.box.y0), 2) and cell.box.holds((shape.box.x1, shape.box.y1), 2) for cell in table.cells)]
                if sum(part.width * part.height for part in over) >= 0.15 * box.width * box.height or len(over) >= 30:
                    table = None
            full = sum(any(cell.box.holds(piece.box.middle) for piece in inside) for cell in table.cells) if table and len(table.cells) <= 5000 else 0
            if not table or not full or (len(table.cells) > 60 and full < 0.04 * len(table.cells)):
                loose += [rule for rule in group if rule.color]
                continue
            tables.append(compact(refine(table, inside)))
        if not self.slides:
            tables, art, loose = self.find_diagrams(tables, art, images, loose)
        for table in list(tables):  # a color behind some of the words in a cell isn't a table of its own
            if len(table.cells) == 1 and not table.cells[0].edges and any(other is not table and any(cell.box.holds(table.box.middle) and cell.box.width > table.box.width + 3 for cell in other.cells) for other in tables):
                tables.remove(table)
                for piece in pieces:
                    if table.box.holds(piece.box.middle):
                        piece.marker = piece.marker or table.cells[0].fill
        for fill in fills:  # colors that aren't part of a table are drawings
            if not any(table.box.holds(fill.box.middle, 2) for table in tables):
                art = [*art, fill]
        # Lines that ended up inside a table's cell belong to it, not to the page.
        return tables, loose, art

    def find_diagrams(self, tables, art, images, loose):
        """Boxes and arrows that belong together are one drawing, not a row of small tables."""
        wide = 0.6 * self.page.width
        paper = self.page.width * self.page.height
        frames = [(table, cell.box) for table in tables for cell in table.cells if cell.box.width * cell.box.height > 0.03 * paper]
        for table, box in frames:  # a chart in a frame, with its title and names
            inside = [shape for shape in art if box.holds(shape.box.middle) and shape.box.width <= box.width and shape.box.height <= box.height]
            words = [piece for piece in self.page.pieces if box.holds(piece.box.middle)]
            if len(table.cells) == 1 and any(piece.angle for piece in words):  # boxes with a name along the side are drawn too
                inside += [other for other in tables if other is not table and other.box.width < box.width and box.holds(other.box.middle)]
                least = 1 if any(isinstance(other, Table) for other in inside) else 3
            else:
                least = 3
            if len(inside) < least or sum(len(piece.text) for piece in words) > 400:
                continue
            area = around(shape.box for shape in inside)
            if area.width > 0.5 * box.width and area.height > 0.4 * box.height:
                if len(table.cells) == 1:
                    tables = [other for other in tables if other is not table]
                else:
                    box = Box(box.x0 + 1, box.y0 + 1, box.x1 - 1, box.y1 - 1)
                near = [shape for shape in self.page.shapes if box.holds(shape.box.middle)]
                lines = [rule for rule in self.page.rules if box.holds(rule.box.middle, 1)]
                tables = [other for other in tables if other is table or not box.holds(other.box.middle)]
                art = [shape for shape in art if shape not in near] + [Shape(box, "framed", objects=[thing for part in (*near, *lines) for thing in part.objects])]
                loose = [rule for rule in loose if not box.holds(rule.box.middle, 1)]
                images[:] = [shape for shape in images if shape not in near]
        boxes = [table for table in tables if len(table.cells) == 1]
        parts = [*boxes, *art, *(rule for rule in loose if rule.box.width < wide)]
        if len(art) < 3 or len(parts) < 8:
            return tables, art, loose
        for members in clusters([part.box for part in parts], 1.4 * self.size):
            chosen = [parts[n] for n in members]
            drawn = [part for part in chosen if isinstance(part, Shape)]
            framed = [part for part in chosen if isinstance(part, Table)]
            if len(chosen) < 8 or not (len(drawn) >= 12 or (len(drawn) >= 3 and len(framed) >= 3)):
                continue
            area = around(part.box for part in chosen)
            gone = [table for table in tables if table in framed or (area.holds(table.box.middle) and table.box.width < 0.8 * area.width)]
            near = [shape for shape in self.page.shapes if area.holds(shape.box.middle) and shape.box.width <= area.width + 4 and shape.box.height <= area.height + 4]
            lines = [rule for rule in self.page.rules if area.holds(rule.box.middle) and rule.box.width <= area.width + 4]
            tables = [table for table in tables if table not in gone]
            art = [shape for shape in art if shape not in near]
            loose = [rule for rule in loose if rule not in chosen]
            images[:] = [shape for shape in images if shape not in near]
            art.append(Shape(area, "diagram", objects=[thing for part in (*near, *lines) for thing in part.objects]))
        return tables, art, loose

    def fill_tables(self, tables, pieces, dividers):
        """Puts everything in its cell, the smallest tables first, and returns what stays outside."""
        blocks = [*(figure for figure in self.figures if figure.kind != "behind"), *dividers]
        tables = sorted(tables, key=lambda table: table.box.width * table.box.height)
        for table in tables:
            for cell in table.cells:
                inner = [block for block in blocks if cell.box.holds(block.box.middle) and block.box.width <= cell.box.width + 6 and block.box.height <= cell.box.height + 6]
                words = [piece for piece in pieces if cell.box.holds(piece.box.middle)]
                turned = [piece for piece in self.turned if cell.box.holds(piece.box.middle)]
                if turned and not words:
                    cell.angle = turned[0].angle
                    words = [lay_flat(piece, cell.box) for piece in turned]
                    self.turned = [piece for piece in self.turned if piece not in turned]
                    frame = flat(cell.box, cell.angle, cell.box)
                else:
                    frame = cell.box
                    if words:
                        taken = set(map(id, words))
                        pieces = [piece for piece in pieces if id(piece) not in taken]
                blocks = [block for block in blocks if block not in inner]
                cell.blocks = blocks_of(self.flow([*inner, *lines_of(words)], nested=True, frame=frame))
            blocks.append(table)
        return blocks + lines_of(pieces)

    # Pictures

    def find_figures(self, pieces, rules, art, images, tables):
        """Joins drawings that belong together, with the words on them, and leaves single lines as dividers."""
        page = self.page.paper
        dividers, figures = [], []
        shapes = [(shape.box, shape.objects, shape.kind) for shape in (*art, *images)]
        for rule in rules:
            touching = any(shape.box.touches(rule.box, 3) for shape in art) or sum(other.box.touches(rule.box, 3) for other in rules[:400]) > 2
            if rule.box.width < 5 * self.size and rule.box.width > rule.box.height and all(any(piece.box.touches(side) for piece in pieces if piece.angle == 0) for side in (rule.box._replace(y0=rule.box.y0 - 2, y1=rule.box.y0 - 1), rule.box._replace(y0=rule.box.y1 + 1, y1=rule.box.y1 + 2))):
                continue  # the line of a fraction
            if not touching and rule.box.width > 20 and rule.box.width > rule.box.height:
                dividers.append(Divider(rule.box, rule.color, rule.width))
            else:
                shapes.append((rule.box, rule.objects, "art"))
        groups = clusters([shape[0] for shape in shapes], 4)
        if len(groups) > 60:  # a map or a plan: one drawing with the words on top
            figures.append(Figure(around(shape[0] for shape in shapes).cut(page), [thing for shape in shapes for thing in shape[1]], "behind"))
            groups = []
        for members in groups:
            box = around(shapes[n][0] for n in members).cut(page)
            kinds = {shapes[n][2] for n in members}
            objects = [thing for n in members for thing in shapes[n][1]]
            if min(box.width, box.height) > 3 and not (box := self.page.ink(box, objects)):
                continue
            if max(box.width, box.height) < 3:
                continue
            words = [piece for piece in pieces if box.holds(piece.box.middle)]
            if self.slides and "art" in kinds and max(box.width, box.height) >= 9:
                objects += [thing for rule in self.page.rules if max(rule.box.width, rule.box.height) < 5 and box.holds(rule.box.middle) for thing in rule.objects]
                figures.append(Figure(Box(box.x0 - 0.75, box.y0 - 0.75, box.x1 + 0.75, box.y1 + 0.75).cut(page), objects, "behind"))
                continue
            if not self.slides and (beside := self.next_to(box, pieces)) and not words and (len(objects) > 1 or kinds == {"image"}):  # an icon in a line of text
                size = beside.style.size
                pieces.append(Piece(PICTURE, Box(box.x0, beside.base - 0.8 * size, box.x1, beside.base + 0.2 * size), beside.base, beside.style, figure=Figure(box, objects, "image" if kinds == {"image"} else "art")))
                continue
            if max(box.width, box.height) < 9 and not words:  # a bullet that was drawn
                beside = [piece for piece in pieces if piece.box.y0 < box.middle[1] < piece.box.y1]
                if len(objects) > 1 or any(-30 < piece.box.x1 - box.x0 <= 2 for piece in beside):  # an icon inside a line
                    figures.append(Figure(box, objects, "behind"))
                    continue
                if any(0 < piece.box.x0 - box.x1 < 30 for piece in beside):
                    size = self.size
                    pieces.append(Piece("•", Box(*box[:3], box.y1), box.middle[1] + 0.3 * size, neighbour(pieces, box).style._replace(bold=False, italic=False), space=True))
                    continue
            if min(box.width, box.height) < 1.5 and "art" in kinds:
                (dividers if box.width > box.height else self.posts).append(Divider(box, "000000", 0.5))
                continue
            if "art" in kinds:  # with the strokes that were too short to count as lines
                objects += [thing for rule in self.page.rules if max(rule.box.width, rule.box.height) < 5 and box.holds(rule.box.middle) for thing in rule.objects]
            letters = sum(len(piece.text) for piece in words)
            framed = kinds == {"framed"}
            if kinds & {"diagram", "framed"}:
                kinds.add("art")
            elif letters > self.page.labels or (words and box.width * box.height > 0.5 * page.width * page.height) or (words and kinds == {"image"}) or (words and any(table.box.touches(box) for table in tables)):
                figures.append(Figure(box, objects, "behind"))  # words stay words
                continue
            if "art" in kinds:  # the words on and around a drawing are part of it
                near = lines_of([piece for piece in pieces if piece.angle == 0 and piece not in words and box.touches(piece.box, 3 * piece.style.size)]) if box.height > 40 and not framed else []
                near += [line_of([piece], piece.base, piece.style.size) for piece in pieces if piece.angle != 0 and piece not in words] if near else []
                for _ in range(2):
                    labels = [line for line in near if line.box.width < 0.35 * box.width and box.touches(around(piece.box for piece in line.pieces), 0.5 * line.size) or (line.box.width < 4 * line.size and box.touches(line.box, 1.2 * line.size))]
                    near = [line for line in near if line not in labels]
                    if labels:
                        words += [piece for line in labels for piece in line.pieces]
                        box = around((box, *(piece.box for line in labels for piece in line.pieces))).cut(page)
                taken = set(map(id, words))
                pieces = [piece for piece in pieces if id(piece) not in taken]
                figures.append(Figure(Box(box.x0 - 0.75, box.y0 - 0.75, box.x1 + 0.75, box.y1 + 0.75).cut(page), None if words else objects, "art"))  # half of a line stands outside its path
            else:
                figures.append(Figure(box, objects))
        flat_, done = [figure for figure in figures if figure.kind != "behind"], [figure for figure in figures if figure.kind == "behind"]
        for figure in sorted(flat_, key=lambda figure: -figure.box.width * figure.box.height):  # what lies inside another picture, or against it, is part of it
            def level(other):  # right next to it
                return other.box.touches(figure.box, 4) and min(other.box.y1, figure.box.y1) - max(other.box.y0, figure.box.y0) > 0.8 * min(other.box.height, figure.box.height)
            whole = next((other for other in done if other.kind != "behind" and (other.box.holds(figure.box.middle) or level(other))), None)
            if whole:
                whole.box = around((whole.box, figure.box))
                whole.objects = whole.objects + figure.objects if whole.objects and figure.objects else None
                whole.kind = "art"
            else:
                done.append(figure)
        for figure in done:  # boxes in a drawing aren't tables, once their words are part of it
            for table in [table for table in tables if figure.kind == "art" and table.box.cut(figure.box) == table.box and not any(table.box.holds(piece.box.middle) for piece in pieces)]:
                tables.remove(table)
                figure.objects = None
        return done, dividers, pieces

    def next_to(self, box, pieces):
        """The word that a small picture stands right next to, in the same line."""
        for piece in pieces:
            size = piece.style.size
            if piece.angle == 0 and 5 < box.height < 2 * size and box.width < 6 * size and box.y0 < piece.base - 0.2 * size and piece.base - 0.8 * size < box.y1 < piece.base + 0.6 * size and (-1 < piece.box.x0 - box.x1 < size or -1 < box.x0 - piece.box.x1 < size) and piece.text != PICTURE:
                return piece

    # Reading order

    def flow(self, items, nested, frame=None):
        """Splits a part of the page into bands of one or more columns. Inside a column or a cell there's only one band."""
        if not items:
            return []
        frame = frame or around(item.box for item in items)
        bands, plain = [], []

        def close():
            if plain:
                box = around(item.box for item in plain)
                bands.append(Band(box, [(frame.x0, frame.x1, self.single(plain, frame, nested))]))
                plain.clear()

        # Columns of running text come first, because the lines of two columns next to each other look like a table.
        for group, parts in self.side_by_side(heal(items), frame):
            full = sum(running(part) for _, part in parts)
            busy = all(running(part) or len(part) >= 8 or any(not isinstance(item, Line) for item in part) for _, part in parts)
            if full >= 2 or (full and busy):
                box = around(item.box for item in group)
                inner = [(place, self.flow(part, True, Box(place.x0, box.y0, place.x1, box.y1))) for place, part in parts]
                if nested:
                    plain.append(self.beside(parts, box, frame))
                else:
                    close()
                    bands.append(Band(box, [(place.x0, place.x1, blocks_of(flow)) for place, flow in inner]))
            else:
                plain.extend(group)
        close()
        return bands

    def side_by_side(self, items, frame):
        """Goes down the page, and yields what belongs together: things in one column, or in parts next to each other."""
        rows = stack(items)
        number = 0
        while number < len(rows):
            gaps = holes(rows[number], self.size)
            end = last = number + 1
            while gaps and end < len(rows):
                shared = [both for a in gaps for b in free(rows[end], frame) if (both := (max(a[0], b[0]), min(a[1], b[1])))[1] - both[0] >= min(max(5, 0.5 * self.size), 0.9 * (a[1] - a[0]))]
                apart = min(item.box.y0 for item in rows[end]) - max(item.box.y1 for item in rows[end - 1])
                if not shared or apart > 6 * self.size:
                    break
                gaps = widest(shared, gaps)
                end += 1
                if holes(rows[end - 1], self.size) or apart < 0.9 * self.size:
                    last = end
            group = [item for row in rows[number:last] for item in row]
            cuts = [-1e4, *(sum(gap) / 2 for gap in gaps), 1e4]
            parts = [part for a, b in zip(cuts, cuts[1:]) if (part := [item for item in group if a <= item.box.middle[0] < b])]
            if len(parts) < 2:
                yield group, []
            else:
                yield group, [(around(item.box for item in part), part) for part in parts]
            number = last

    def single(self, items, frame, nested):
        """What's in one column, with tables without lines and things that stand next to each other."""
        done = []
        for group, parts in self.side_by_side(self.streams(items), frame):
            pictures = [part for _, part in parts if all(isinstance(item, Figure) for item in part)]
            if not parts or (all(isinstance(item, Line) for item in group) and len(stack(group)) == 1):
                done.extend(group)
            elif len(pictures) == len(parts) - 1 and not nested:  # text beside pictures runs around them
                for part in pictures:
                    for item in part:
                        item.place = "float"
                done.extend(group)
            else:
                done.append(self.beside(parts, around(item.box for item in group), frame))
        return self.blocks(done, frame)

    def streams(self, items):
        """Tables without lines, with their headings when those stand on a color."""
        bars = {}
        for item in items:
            if isinstance(item, Table) and len(item.cells) == 1 and item.cells[0].fill and item.box.height < 2.4 * self.size and all(isinstance(block, Paragraph) and len(block.lines) == 1 for block in item.cells[0].blocks):
                words = lines_of([piece for block in item.cells[0].blocks for line in block.lines for piece in line.pieces])
                if len(words) > 1:
                    bars[id(item)] = item, words
        if not bars:
            return stream_tables(items, self.posts)
        done = stream_tables([part for item in items for part in (bars[id(item)][1] if id(item) in bars else [item])], self.posts)
        for bar, words in bars.values():
            table = next((item for item in done if isinstance(item, Table) and item not in items and item.box.holds(bar.box.middle)), None)
            if table:
                for cell in table.cells:
                    if bar.box.y0 < cell.box.middle[1] < bar.box.y1:
                        cell.fill = bar.cells[0].fill
            else:
                done = [item for item in done if item not in words] + [bar]
        return done

    def beside(self, parts, box, frame):
        """Blocks next to each other, as a table without lines."""
        box = Box(box.x0, box.y0, max(box.x1, min(frame.x1, box.x1 + 20)), box.y1)
        xs = [box.x0, *(place.x0 for place, _ in parts[1:]), box.x1]
        cells = []
        for number, (_, part) in enumerate(parts):
            area = Box(xs[number], box.y0, xs[number + 1], box.y1)
            place = around(item.box for item in part)
            end = parts[number + 1][0].x0 - 0.5 * self.size if number + 1 < len(parts) and not running(part) else place.x1
            end = max(end, place.x1)
            cells.append(Cell(0, number, box=area, blocks=blocks_of(self.flow(part, True, Box(place.x0, box.y0, end, box.y1)))))
            for block in cells[-1].blocks:
                if isinstance(block, Paragraph) and block.align in ("right", "center"):
                    block.right += area.x1 - end
        return Table(box, xs, [box.y0, box.y1], cells, lines=False, beside=True)

    def blocks(self, items, frame):
        """One column: lines become paragraphs, the rest stays in its place."""
        done, waiting = [], []
        floats = [item for item in items if isinstance(item, Figure) and item.place == "float"]

        def close():
            if waiting:
                done.extend(paragraphs(waiting, frame, floats, self.size))
                waiting.clear()

        for row in stack([item for item in items if item not in floats]):
            if all(isinstance(item, Line) for item in row):
                waiting.append(sorted(row, key=lambda line: line.box.x0))
            else:
                close()
                for item in sorted(row, key=lambda item: item.box.y0):
                    done.extend(paragraphs([[item]], frame, floats, self.size) if isinstance(item, Line) else [item])
        close()
        return sorted(floats, key=lambda item: item.box.y0) + done


def blocks_of(bands):
    return [block for band in bands for column in band.columns for block in column[2]]


def running(part):
    """Whether this is a column of running text, whose lines go from side to side."""
    lines = [item for item in part if isinstance(item, Line)]
    if len(lines) < 4:
        return False
    wide = max(line.box.x1 for line in lines) - min(line.box.x0 for line in lines)
    return wide > 14 * lines[0].size and statistics.median(line.box.width for line in lines) > 0.72 * wide


def typical(pieces):
    sizes = [piece.style.size for piece in pieces for _ in piece.text]
    return statistics.median(sizes) if sizes else 10


def neighbour(pieces, box):
    return min(pieces, key=lambda piece: abs(piece.box.middle[1] - box.middle[1]) * 5 + abs(piece.box.x0 - box.x1))


# Lines on the page


def tidy_rules(rules):
    """Joins lines that were drawn in parts, such as dotted lines and the borders of each cell."""
    done = []
    for flat_ in (True, False):
        def along(box): return (box.x0, box.x1) if flat_ else (box.y0, box.y1)
        def beside(box): return (box.y0 + box.y1) / 2 if flat_ else (box.x0 + box.x1) / 2
        some = [rule for rule in rules if (rule.box.width >= rule.box.height if flat_ else rule.box.height >= rule.box.width)]
        some.sort(key=lambda rule: (round(beside(rule.box)), along(rule.box)[0]))
        open_ = {}
        for rule in some:
            key = round(beside(rule.box))
            last = next((open_[k] for k in (key, key - 1, key + 1) if k in open_ and abs(beside(open_[k].box) - beside(rule.box)) < 1 and along(rule.box)[0] - along(open_[k].box)[1] < 2.5 and along(rule.box)[0] >= along(open_[k].box)[0] - 1), None)
            if last and (last.color == rule.color or along(rule.box)[1] - along(rule.box)[0] < 4):
                last.box = around((last.box, rule.box))
                last.objects += rule.objects
                last.width = max(last.width, rule.width)
            else:
                open_[key] = Rule(rule.box, rule.color, rule.width, list(rule.objects))
                done.append(open_[key])
    return [rule for rule in done if max(rule.box.width, rule.box.height) >= 5]


def crossed(rule, rules):
    """Whether an upright line meets this one, which makes it part of a table."""
    return any(other.box.height > other.box.width and other.box.height > 6 and other.box.touches(rule.box, 1.5) for other in rules)


def sides(fill):
    x0, y0, x1, y1 = fill.box
    return [Rule(box, "", 0, fill.objects) for box in (Box(x0, y0, x1, y0), Box(x0, y1, x1, y1), Box(x0, y0, x0, y1), Box(x1, y0, x1, y1))]


def clusters(boxes, slack):
    """Groups of boxes that touch, as lists of their numbers."""
    parent = list(range(len(boxes)))

    def root(n):
        while parent[n] != n:
            parent[n] = parent[parent[n]]
            n = parent[n]
        return n

    order = sorted(range(len(boxes)), key=lambda n: boxes[n].y0)
    active = []
    for n in order:
        active = [m for m in active if boxes[m].y1 + slack >= boxes[n].y0]
        for m in active:
            if boxes[m].x0 - slack <= boxes[n].x1 and boxes[n].x0 <= boxes[m].x1 + slack:
                parent[root(m)] = root(n)
        active.append(n)
    groups = {}
    for n in range(len(boxes)):
        groups.setdefault(root(n), []).append(n)
    return list(groups.values())


def connect(level, plumb):
    rules = [*level, *plumb]
    return [[rules[n] for n in group] for group in clusters([rule.box for rule in rules], 2)]


def gather(values, slack=3):
    """Positions that are nearly the same, as one."""
    groups = []
    for value in sorted(values):
        if groups and value - groups[-1][-1] <= slack and value - groups[-1][0] <= 2 * slack:
            groups[-1].append(value)
        else:
            groups.append([value])
    return [sum(group) / len(group) for group in groups]


def build(group, fills):
    """A table from lines that cross."""
    level = [rule for rule in group if rule.box.width >= rule.box.height]
    plumb = [rule for rule in group if rule.box.width < rule.box.height]
    xs = gather([rule.box.middle[0] for rule in plumb])
    ys = gather([rule.box.middle[1] for rule in level])
    whole = around(rule.box for rule in group)
    if xs and whole.x0 < xs[0] - 8:
        xs.insert(0, whole.x0)
    if xs and whole.x1 > xs[-1] + 8:
        xs.append(whole.x1)
    if ys and whole.y0 < ys[0] - 8:
        ys.insert(0, whole.y0)
    if ys and whole.y1 > ys[-1] + 8:
        ys.append(whole.y1)
    rows, columns = len(ys) - 1, len(xs) - 1
    if rows < 1 or columns < 1 or rows * columns > 20000:
        return None

    upright, across = {}, {}
    for rule in plumb:
        n = min(range(len(xs)), key=lambda n: abs(xs[n] - rule.box.middle[0]))
        upright.setdefault(n, []).append(rule)
    for rule in level:
        n = min(range(len(ys)), key=lambda n: abs(ys[n] - rule.box.middle[1]))
        across.setdefault(n, []).append(rule)

    def edge(rules, start, end, upright_):
        """The line that covers this part of a border, a drawn one before the edge of a color."""
        a, b = start + 0.25 * (end - start), end - 0.25 * (end - start)
        hits = [rule for rule in rules if ((rule.box.y0, rule.box.y1) if upright_ else (rule.box.x0, rule.box.x1))[0] <= a + 0.5 and ((rule.box.y0, rule.box.y1) if upright_ else (rule.box.x0, rule.box.x1))[1] >= b - 0.5]
        return next((rule for rule in hits if rule.color), hits[0] if hits else None)

    left = {(r, c): edge(upright.get(c, []), ys[r], ys[r + 1], True) for r in range(rows) for c in range(columns + 1)}
    top = {(r, c): edge(across.get(r, []), xs[c], xs[c + 1], False) for r in range(rows + 1) for c in range(columns)}

    owner = {(r, c): (r, c, r, c) for r in range(rows) for c in range(columns)}  # the cells that each place belongs to
    for r in range(rows):
        for c in range(columns):
            for other, line in (((r, c + 1), left[r, c + 1]), ((r + 1, c), top[r + 1, c])):
                if not line and other in owner and owner[r, c] != owner[other]:
                    a, b = owner[r, c], owner[other]
                    merged = (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))
                    while True:  # a cell is always a rectangle, so take in whatever it covers now
                        covered = {owner[y, x] for y in range(merged[0], merged[2] + 1) for x in range(merged[1], merged[3] + 1)}
                        grown = (min(o[0] for o in covered), min(o[1] for o in covered), max(o[2] for o in covered), max(o[3] for o in covered))
                        if grown == merged:
                            break
                        merged = grown
                    for y in range(merged[0], merged[2] + 1):
                        for x in range(merged[1], merged[3] + 1):
                            owner[y, x] = merged
    cells = []
    for r0, c0, r1, c1 in sorted(set(owner.values())):
        box = Box(xs[c0], ys[r0], xs[c1 + 1], ys[r1 + 1])
        cell = Cell(r0, c0, r1 - r0 + 1, c1 - c0 + 1, box)
        for name, line in (("top", top[r0, c0]), ("bottom", top[r1 + 1, c0]), ("left", left[r0, c0]), ("right", left[r0, c1 + 1])):
            if line and line.color:
                cell.edges[name] = (line.color, line.width)
        under = [fill for fill in fills if fill.box.holds(box.middle) and min(fill.box.x1, box.x1) - max(fill.box.x0, box.x0) > 0.7 * box.width and min(fill.box.y1, box.y1) - max(fill.box.y0, box.y0) > 0.6 * box.height]
        if under:
            cell.fill = max(under, key=lambda fill: fill.order).color
        cells.append(cell)
    return Table(Box(xs[0], ys[0], xs[-1], ys[-1]), xs, ys, cells)


def compact(table):
    """Takes out rows and columns that no cell starts in."""
    for places, start, count in ((table.ys, "row", "rows"), (table.xs, "column", "columns")):
        used = sorted({getattr(cell, start) for cell in table.cells})
        if len(used) == len(places) - 1 or used[0] != 0:
            continue
        for cell in table.cells:
            first, end = getattr(cell, start), getattr(cell, start) + getattr(cell, count)
            setattr(cell, count, sum(first <= place < end for place in used))
            setattr(cell, start, used.index(first))
        places[:] = [*(places[place] for place in used), places[-1]]
    return table


def refine(table, pieces):
    """Splits rows and columns that have no lines between them. Numbers under each other are rows of their own."""
    rows, columns = len(table.ys) - 1, len(table.xs) - 1
    if len(table.cells) == 1 or not pieces or rows * columns > 5000:
        return table
    held = {id(cell): lines_of([piece for piece in pieces if piece.angle == 0 and cell.box.holds(piece.box.middle)]) for cell in table.cells}
    more_rows, more_columns, splits = {}, {}, {}
    for least in (3, 1):  # first the rows that are clearly lists of numbers, then the shorter ones in the same columns
        for r in range(rows):
            here = [cell for cell in table.cells if cell.row == r]
            counts = []
            for cell in here:
                lines = held[id(cell)]
                bases, counted = gather([line.base for line in lines], 2), gather([line.base for line in lines if COUNT.match(line.text)], 2)
                if len(counted) >= least and len(bases) >= 2 and len(counted) >= (0.7 if least > 1 else 0.3) * len(bases) and (least > 1 or cell.column in splits):
                    counts.append(cell)
            if not counts or r in more_rows:
                continue
            high = counts[0].rows  # more than one row when something beside it begins halfway
            if any(cell.rows != high and cell.columns == 1 and held[id(cell)] for cell in here) or any(r < cell.row < r + high and held[id(cell)] for cell in table.cells if cell.columns == 1):
                continue
            lines = [line for cell in here if cell.rows == high for line in held[id(cell)]]
            size = statistics.median(line.size for line in lines)
            bases = gather([line.base for line in lines], 0.35 * size)
            if any(b - a < 0.9 * size for a, b in zip(bases, bases[1:])):  # the lines of these cells don't stand next to each other
                continue
            cuts = [(a + b) / 2 - 0.3 * size for a, b in zip(bases, bases[1:])]
            more_rows[r] = [next((y for y in table.ys[r + 1 : r + high] if abs(y - cut) < 0.3 * size), cut) for cut in cuts]
            for cell in counts:
                if cell.columns == 1 and least > 1:
                    more_columns.setdefault(cell.column, []).extend(held[id(cell)])
        if not more_rows:
            return table
        for c, lines in more_columns.items() if least > 1 else ():
            rows_ = {}
            for line in lines:
                rows_.setdefault(round(line.base), []).append(line)
            splits[c] = strips(list(rows_.values()), table.xs[c], table.xs[c + 1])
    xs = sorted([*table.xs, *(cut for cuts in splits.values() for cut in cuts)])
    ys = sorted({*table.ys, *(cut for cuts in more_rows.values() for cut in cuts)})
    cells = []
    for cell in table.cells:
        tops = [table.ys[cell.row], *more_rows.get(cell.row, []), table.ys[cell.row + cell.rows]] if cell.row in more_rows else [cell.box.y0, cell.box.y1]
        # A cell above the split numbers that has words over each of them, such as a heading, is split too.
        cuts = splits.get(cell.column, []) if cell.columns == 1 else []
        whole = [piece for line in held[id(cell)] for piece in line.pieces]
        if cuts and cell.row not in more_rows and any(piece.box.x0 < cut - 1 and piece.box.x1 > cut + 1 for piece in whole for cut in cuts):
            cuts = []
        lefts = [cell.box.x0, *cuts, cell.box.x1]
        for top, bottom in zip(tops, tops[1:]):
            if any(piece.box.x0 < cut - 1 and piece.box.x1 > cut + 1 and top < piece.box.middle[1] < bottom for piece in whole for cut in cuts):  # a heading over all of them
                ends = [cell.box.x0, cell.box.x1]
            else:
                ends = lefts
            for left, right in zip(ends, ends[1:]):
                r, c = ys.index(top), xs.index(left)
                edges = {side: edge for side, edge in cell.edges.items() if (side != "top" or top == tops[0]) and (side != "bottom" or bottom == tops[-1]) and (side != "left" or left == lefts[0]) and (side != "right" or right == lefts[-1])}
                cells.append(Cell(r, c, ys.index(bottom) - r, xs.index(right) - c, Box(left, top, right, bottom), fill=cell.fill, edges=edges))
    return Table(table.box, xs, ys, cells)


def flat(box, angle, around_):
    """Where a box is after turning everything in a cell until its text is level."""
    if angle == 90:
        return Box(around_.x0 + box.y0 - around_.y0, around_.y0 + around_.x1 - box.x1, around_.x0 + box.y1 - around_.y0, around_.y0 + around_.x1 - box.x0)
    if angle == 270:
        return Box(around_.x0 + around_.y1 - box.y1, around_.y0 + box.x0 - around_.x0, around_.x0 + around_.y1 - box.y0, around_.y0 + box.x1 - around_.x0)
    return box


def lay_flat(piece, cell):
    box = flat(piece.box, piece.angle, cell)
    return Piece(piece.text, box, box.y1 - 0.2 * piece.style.size, piece.style, 0, piece.space, piece.link, marker=piece.marker)


# Lines of text


def vocabulary(pages):
    """The words that stand on these pages, to tell a divided word from one that has a hyphen."""
    return {word for layout in pages for piece in layout.words for word in re.findall(r"[^\W\d_]+(?:-[^\W\d_]+)*", piece.text.lower())}


def join(text, following, words):
    """How the end of a line meets the start of the next."""
    if text.endswith(("-", "\u2010")) and len(text) > 2 and following[:1].islower():
        before, after = re.findall(r"[^\W\d_]*$", text[:-1])[0].lower(), re.findall(r"^[^\W\d_]*", following)[0].lower()
        # A hyphen that Word only shows at the end of a line, so that the word is whole and lines end where they did.
        return text[:-1] + SOFT if before and f"{before}-{after}" not in words else text
    if ASIAN.match(text[-1:]) and ASIAN.match(following[:1]):
        return text
    return text + " "


def lines_of(pieces):
    """Puts pieces that stand on the same line together, and splits lines at wide gaps."""
    rows = []
    for piece in sorted(pieces, key=lambda piece: (-round(piece.style.size), piece.base)):  # small raised letters join the text beside them
        size = piece.style.size
        best = None
        for row in rows:
            off = abs(piece.base - row[0])
            overlap = min(piece.box.y1, row[2]) - max(piece.box.y0, row[1])
            level = off < 0.25 * max(size, 4)
            if not level and (overlap <= 0.55 * min(piece.box.height, row[2] - row[1]) or abs(size - row[3]) <= 0.15 * row[3]):
                continue
            beside = any(-0.25 * row[3] < piece.box.x0 - other.box.x1 < 0.4 * row[3] or -0.25 * row[3] < other.box.x0 - piece.box.x1 < 0.4 * row[3] for other in row[4])
            # The line of another column can be nearly as high, so what stands right beside it counts for more.
            if (level or beside) and (best is None or (not beside, off) < best[1]):
                best = row, (not beside, off)
        best = best and best[0]
        if best:
            best[4].append(piece)
            if size > best[3]:
                best[0], best[1], best[2], best[3] = piece.base, piece.box.y0, piece.box.y1, size
        else:
            rows.append([piece.base, piece.box.y0, piece.box.y1, size, [piece]])
    done = []
    for base, _, _, size, row in rows:
        row.sort(key=lambda piece: piece.box.x0)
        part = [row[0]]
        for piece in row[1:]:
            gap = piece.box.x0 - part[-1].box.x1
            lead = len(part) == 1 and (gap < 2.2 * size and BULLET.match(part[0].text) or gap < 3 * size and re.match(r"[\d.]{1,8}$", part[0].text) and re.search(r"[.…]{6}", piece.text))
            if gap > max(0.95 * size, 5) and not lead:
                done.append(line_of(part, base, size))
                part = []
            elif gap > SPACE * size:
                part[-1].space = True
            part.append(piece)
        done.append(line_of(part, base, size))
    return done


def line_of(pieces, base, size):
    counted = {}
    for piece in pieces:
        counted[piece.style.size] = counted.get(piece.style.size, 0) + len(piece.text)
    main = max(counted, key=counted.get)
    on = [piece.base for piece in pieces if piece.style.size == main]
    base = statistics.median(on) if on else base
    for piece in pieces:
        if piece.style.size < 0.85 * main and abs(piece.base - base) > 0.1 * main:
            piece.raised = 1 if piece.base < base else -1
    pieces[-1].space = False
    box = around(piece.box for piece in pieces)
    return Line(pieces, Box(box.x0, base - 0.8 * main, box.x1, base + 0.2 * main), base, main)


def heal(items):
    """Joins the parts of a line that only had a wide space in it: the lines above and below run across that place."""
    lines = sorted((item for item in items if isinstance(item, Line)), key=lambda line: (line.base, line.box.x0))
    gone = set()
    for number, line in enumerate(lines):
        for other in lines[number + 1 : number + 6]:
            gap = other.box.x0 - line.box.x1
            if abs(other.base - line.base) > 0.2 * line.size or id(line) in gone:
                break
            if not 0 < gap < 3 * line.size:
                continue
            near = [item for item in lines[max(0, number - 8) : number + 12] if 0.5 * line.size < abs(item.base - line.base) < 2 * line.size]
            if any(item.box.x0 < line.box.x1 - line.size and item.box.x1 > other.box.x0 + line.size for item in near):
                line.pieces[-1].space = True
                other.pieces[:0] = line.pieces
                other.box = around((line.box, other.box))
                gone.add(id(line))
                break
    return [item for item in items if id(item) not in gone]


def stack(items):
    """Rows of things that are side by side, from top to bottom."""
    rows = []
    bottom = None
    for item in sorted(items, key=lambda item: item.box.y0):
        slack = 0.25 * min(item.box.height, 12)
        if rows and item.box.y0 + slack < bottom:
            rows[-1].append(item)
            bottom = max(bottom, item.box.y1)
        else:
            rows.append([item])
            bottom = item.box.y1
    return rows


def holes(row, size):
    """The empty strips between things in a row. Beside a table with lines, and between two pictures, they can be narrow."""
    found, end, before = [], None, ""
    for item in sorted(row, key=lambda item: item.box.x0):
        box = item.box
        kind = "table" if isinstance(item, Table) and item.lines else "picture" if isinstance(item, Figure) else ""
        narrow = "table" in (kind, before) or kind == before == "picture"
        if end is not None and box.x0 - end >= (0.5 if narrow else max(5, 0.6 * size)):
            found.append((end, box.x0))
        if end is None or box.x1 > end:
            end, before = box.x1, kind
    return found


def free(row, frame):
    boxes = sorted((item.box for item in row), key=lambda box: box.x0)
    return [(frame.x0 - 1, boxes[0].x0), *holes(row, 0), (max(box.x1 for box in boxes), frame.x1 + 1)]


def widest(shared, gaps):
    """One strip for each strip there was."""
    best = {}
    for strip in shared:
        n = next(n for n, gap in enumerate(gaps) if gap[0] <= strip[0] and strip[1] <= gap[1])
        if n not in best or strip[1] - strip[0] > best[n][1] - best[n][0]:
            best[n] = strip
    return [best[n] for n in sorted(best)]


# Tables without lines


def stream_tables(items, posts=()):
    """Finds text in columns that line up over several rows, which is a table without lines."""
    lines = [item for item in items if isinstance(item, Line)]
    rest = [item for item in items if not isinstance(item, Line)]
    rows = []
    for line in sorted(lines, key=lambda line: line.base):
        if rows and abs(line.base - rows[-1][0].base) < 0.3 * max(line.size, 4):
            rows[-1].append(line)
        else:
            rows.append([line])
    done, number = [], 0
    while number < len(rows):
        end = number
        misses = 0
        last = number
        while end < len(rows):
            row = rows[end]
            if end > number:
                pitch = row[0].base - rows[end - 1][0].base
                between = Box(-1e4, rows[end - 1][0].base, 1e4, row[0].base - row[0].size)
                if pitch > 3.2 * row[0].size or any(between.touches(item.box) and item.box.height > 4 for item in rest):
                    break
            misses = 0 if len(row) >= 2 else misses + 1
            if misses > 2:
                break
            if len(row) >= 2:
                last = end
            end += 1
        long = last - number >= 2 or (last > number and all(len(row) >= 3 for row in rows[number : last + 1]))
        table = columns_of(rows[number : last + 1], rest, posts) if long and len(rows[number]) >= 2 else None
        if table:
            done.append(table)
            number = last + 1
        else:
            done.extend(rows[number])
            number += 1
    return done + [item for item in rest if not any(isinstance(table, Table) and not table is item and isinstance(item, Divider) and table.box.holds(item.box.middle, 6) for table in done)]


def strips(rows, left, right):
    """Where the empty strips between columns are: places that no word covers, or hardly any in a long table."""
    words = [[(piece.box.x0, piece.box.x1) for line in row for piece in line.pieces] for row in rows]
    size = statistics.median(line.size for row in rows for line in row)
    step = 0.5
    cover = [0] * (int((right - left) / step) + 2)
    for row in words:
        seen = set()
        for a, b in row:
            seen.update(range(max(0, int((a - left) / step)), min(len(cover), int((b - left) / step) + 1)))
        for n in seen:
            cover[n] += 1
    allowed = 0 if len(rows) < 6 else 0.12 * len(rows)
    narrow = (0.8 if len(rows) < 6 else 0.45) * size
    cuts, start = [], None
    first = next((n for n, count in enumerate(cover) if count > allowed), 0)
    for n, count in enumerate(cover[first:], first):
        if count <= allowed:
            start = n if start is None else start
        elif start is not None:
            if (n - start) * step >= narrow:
                cuts.append(left + (start + n) / 2 * step)
            start = None
    return cuts


def columns_of(rows, rest, posts):
    left, right = min(line.box.x0 for row in rows for line in row), max(line.box.x1 for row in rows for line in row)
    size = statistics.median(line.size for row in rows for line in row)
    cuts = strips(rows, left, right)
    if not cuts:
        return None
    right += 2  # so that the longest text doesn't break when its letters turn out a little wider
    xs = [left, *cuts, right]
    grid = []
    for row in rows:
        cells = {}
        for piece in sorted((piece for line in row for piece in line.pieces), key=lambda piece: piece.box.x0):
            n = max(0, sum(cut <= piece.box.middle[0] for cut in cuts))
            cells.setdefault(n, []).append(piece)
        grid.append(cells)
    columns = len(xs) - 1
    filled = [[cells[n] for cells in grid if n in cells] for n in range(columns)]
    if sum(len(column) < 2 for column in filled) > columns // 3 or sum(len(cells) >= 2 for cells in grid) < min(len(grid), max(3, 0.5 * len(grid))):
        return None
    # Columns of running text are full from side to side, line after line. Those of a table aren't.
    def running(n):
        wide = xs[n + 1] - xs[n]
        reach = [max(p.box.x1 for p in part) - min(p.box.x0 for p in part) for part in filled[n]]
        return wide > 14 * size and statistics.median(reach) > 0.72 * wide
    if sum(running(n) for n in range(columns)) >= 2 or (columns == 2 and any(running(n) for n in range(2))):
        return None
    if columns == 2 and len(rows) < 4 and not all(re.search(r"\d", "".join(p.text for p in part)) for part in filled[1]):
        return None
    ys = [min(line.box.y0 for line in rows[0])]
    for above, below in zip(rows, rows[1:]):
        ys.append((max(line.box.y1 for line in above) + min(line.box.y0 for line in below)) / 2)
    ys.append(max(line.box.y1 for line in rows[-1]))
    table = Table(Box(left, ys[0], right, ys[-1]), xs, ys, [], lines=False)
    lines = [item for item in rest if isinstance(item, Divider) and table.box.holds(item.box.middle, 6)]
    for r, cells in enumerate(grid):
        c = 0
        while c < columns:
            pieces = cells.get(c, [])
            span = 1
            # A heading over several columns reaches across the empty strips between them.
            while pieces and c + span < columns and max(p.box.x1 for p in pieces) > xs[c + span] + 0.5 * size:
                pieces = pieces + cells.get(c + span, [])
                span += 1
            box = Box(xs[c], ys[r], xs[c + span], ys[r + 1])
            cell = Cell(r, c, 1, span, box)
            if pieces:
                cell.blocks = paragraphs([[line]] if (line := lines_of(pieces)[0]) and len(lines_of(pieces)) == 1 else [sorted(lines_of(pieces), key=lambda line: line.box.x0)], box, [], size)
            for item in lines:
                if item.box.x0 < box.middle[0] < item.box.x1:
                    if abs(item.box.y0 - ys[r]) < 0.6 * size:
                        cell.edges["top"] = (item.color, item.width)
                    if abs(item.box.y0 - ys[r + 1]) < 0.6 * size:
                        cell.edges["bottom"] = (item.color, item.width)
            for post in posts:
                if post.box.y0 < box.middle[1] < post.box.y1 and box.x0 > left and abs(post.box.x0 - box.x0) < 1.2 * size:
                    cell.edges["left"] = (post.color, post.width)
            table.cells.append(cell)
            c += span
    align_columns(table)
    return table


def align_columns(table):
    """Text in a table without lines leans to one side of its column. Numbers usually lean right."""
    for n in range(len(table.xs) - 1):
        cells = [cell for cell in table.cells if cell.column == n and cell.columns == 1 and cell.blocks]
        if len(cells) < 2:
            continue
        boxes = [cell.blocks[0].box for cell in cells]
        spread = {"left": statistics.pstdev(box.x0 for box in boxes), "right": statistics.pstdev(box.x1 for box in boxes), "center": statistics.pstdev(box.middle[0] for box in boxes)}
        side = min(spread, key=lambda side: (round(spread[side], 1), side != "left"))
        for cell in cells:
            paragraph = cell.blocks[0]
            paragraph.align, paragraph.first, paragraph.indent, paragraph.right = side, 0, 0, 0
            if side == "left":
                paragraph.indent = max(0, min(box.x0 for box in boxes) - table.xs[n])
            elif side == "right":
                paragraph.right = max(0, table.xs[n + 1] - max(box.x1 for box in boxes))


# Paragraphs


def paragraphs(rows, frame, floats, usual):
    """Joins lines into paragraphs. Each row is a list of lines, more than one when there are wide gaps in it."""
    simple = [row[0] for row in rows if len(row) == 1]
    left = min((line.box.x0 for line in simple), default=frame.x0)
    pitches = {}
    for above, below in zip(rows, rows[1:]):
        step = below[0].base - above[0].base
        if abs(above[0].size - below[0].size) < 0.6 and 0.8 * below[0].size < step < 2.6 * below[0].size:
            pitches.setdefault(round(below[0].size), []).append(round(step, 1))
    pitches = {size: smallest_usual(steps) for size, steps in pitches.items()}

    def edge(line):  # how far this line could have gone
        beside = [item.box.x0 for item in floats if item.box.x0 > line.box.middle[0] and item.box.y0 < line.box.y1 and item.box.y1 > line.box.y0]
        return min([frame.x1, *beside])

    def middle(line):
        room = edge(line) - frame.x0
        return abs(line.box.middle[0] - (frame.x0 + edge(line)) / 2) < max(2, 0.012 * room) and line.box.x0 - frame.x0 > 0.06 * room

    done, open_ = [], []

    def close():
        if open_:
            done.append(paragraph(open_, frame, edge, middle, pitches))
            open_.clear()

    for row in rows:
        if len(row) > 1:
            close()
            done.append(tabbed(row, frame))
            continue
        line = row[0]
        if open_ and starts_new(open_, line, edge, middle, pitches, frame.width):
            close()
        open_.append(line)
    close()
    for item, near in zip([*done, *done[1:]], [*done[1:], *done]):
        if len(item.lines) == 1:  # no taller than there's room for
            item.pitch = max(0.95 * item.size, min(item.pitch, abs(near.lines[0].base - item.lines[-1].base) if near.lines[0].base > item.lines[0].base else item.lines[0].base - near.lines[-1].base))
    for item in done:
        item.level = heading(item, usual)
    return done


def smallest_usual(steps):
    """The distance between lines of one paragraph, not between paragraphs."""
    steps = sorted(steps)
    counts = {}
    for step in steps:
        counts[round(step * 2) / 2] = counts.get(round(step * 2) / 2, 0) + 1
    often = max(counts.values())
    return min(step for step, count in counts.items() if count >= max(1, 0.35 * often))


def heavy(line):
    return all(piece.style.bold for piece in line.pieces if piece.text.strip())


def marker_of(line):
    """The width of a bullet or number at the start of a line."""
    first = line.pieces[0]
    if len(line.pieces) > 1 and re.match(r"[-–—\d]", line.pieces[1].text) and re.search(r"\d$", first.text):
        return 0  # "1.14 - 1.30" is an amount
    if len(line.pieces) > 1 and first.space and (BULLET.match(first.text) or NUMBER.match(first.text)):
        return line.pieces[1].box.x0 - line.box.x0
    return 0


def starts_new(open_, line, edge, middle, pitches, wide):
    last, first = open_[-1], open_[0]
    if last.pieces[-1].text.endswith("__"):  # each line of a form is its own
        return True
    size = max(last.size, line.size)
    if abs(last.size - line.size) > 0.12 * size or heavy(last) != heavy(line):
        return True
    step = line.base - last.base
    usual = pitches.get(round(line.size)) or 1.3 * size
    if step > max(1.28 * usual, usual + 2) or step > 2.4 * size:
        return True
    if marker_of(line) or ((COUNT.match(line.text) or COUNT.match(last.text)) and (edge(last) - last.box.x1 > 0.9 * size or last.box.width < 0.6 * wide)):
        return True
    word = line.pieces[0].box.width
    for piece, following in zip(line.pieces, line.pieces[1:]):
        if piece.space:
            break
        word = following.box.x1 - line.box.x0
    if found := ASIAN.search(line.pieces[0].text):  # these lines can break after any letter
        word = (found.start() + 1) * line.size
    centered = middle(last) and middle(line)
    if (2 if centered else 1) * (edge(last) - last.box.x1) > word + 0.9 * size:  # the next word would have fitted
        return True
    if centered:
        return False
    hang = marker_of(first)
    if len(open_) == 1:
        return False if hang and abs(line.box.x0 - first.box.x0 - hang) < 0.8 * size else line.box.x0 - last.box.x0 > 6 * size
    if line.box.x0 - last.box.x0 > 0.7 * size or last.box.x0 - line.box.x0 > 0.7 * size:
        return True
    return False


def paragraph(lines, frame, edge, middle, pitches):
    lines = list(lines)
    box = around(line.box for line in lines)
    size = max(line.size for line in lines)
    steps = [b.base - a.base for a, b in zip(lines, lines[1:])]
    pitch = statistics.median(steps) if steps else pitches.get(round(size)) or 1.2 * size
    result = Paragraph(lines, box, pitch=pitch)
    lefts, rights = [line.box.x0 for line in lines], [edge(line) - line.box.x1 for line in lines]
    slack = max(1.5, 0.15 * size)
    common = max(sum(abs(left - other) < 1 for other in lefts) for left in lefts)
    if all(middle(line) for line in lines) and (len(lines) == 1 or max(lefts) - min(lefts) > slack or len(lines) == 2):
        result.align = "center"
    elif max(rights) - min(rights) < slack and -slack < min(rights) < 2 * slack and common <= max(1, len(lines) // 3) and (max(lefts[1:]) - min(frame.x0, *lefts[1:]) > (slack if len(lines) > 2 else 2 * slack) if len(lines) > 1 else lefts[0] - frame.x0 > 0.35 * frame.width):
        result.align = "right"
    else:
        body = min(lefts[1:]) if len(lines) > 1 else lefts[0]
        result.indent = max(0, body - frame.x0)
        result.first = lefts[0] - body
        if len(lines) == 1 and marker_of(lines[0]):
            result.indent, result.first = lefts[0] - frame.x0 + marker_of(lines[0]), -marker_of(lines[0])
        reach = max(line.box.x1 for line in lines)
        if len(lines) > 2 and all(reach - line.box.x1 < slack for line in lines[:-1]) or (len(lines) == 2 and rights[0] < slack and marker_of(lines[0]) == 0 and rights[0] > -slack):
            result.align = "justify"
        if len(lines) > 1:
            result.right = max(0, min(gap for gap in rights[:-1]) if not any(edge(line) < frame.x1 for line in lines) else 0)
            if result.right < 0.8 * size or result.align == "left":
                result.right = 0 if result.right < 5 * size else max(0, result.right - 0.5 * size)
    return result


def tabbed(row, frame):
    """A line with wide gaps, such as a name on the left and a date on the right."""
    box = around(line.box for line in row)
    pieces = [piece for line in row for piece in line.pieces]
    result = Paragraph([Line(pieces, box, row[0].base, max(line.size for line in row))], box, indent=max(0, row[0].box.x0 - frame.x0), pitch=1.2 * row[0].size)
    for line in row[1:]:
        side = "right" if frame.x1 - line.box.x1 < 3 else "left"
        result.tabs.append((id(line.pieces[0]), (line.box.x1 if side == "right" else line.box.x0) - frame.x0, side))
    return result


def heading(item, usual):
    """1 to 3 for a line that stands out, 0 for ordinary text."""
    text = "".join(line.text for line in item.lines)
    if len(item.lines) > 3 or len(text) > 160 or not re.search(r"[^\W\d_]", text) or item.tabs:
        return 0
    size, bold = item.size, all(heavy(line) for line in item.lines)
    if size >= 1.7 * usual:
        return 1
    if size >= 1.3 * usual:
        return 2
    return 3 if (size >= 1.1 * usual and bold) else 0

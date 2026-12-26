"""Builds real PDFs that store a picture in each of the ways PDF allows."""

import io
import zlib

import pikepdf
from PIL import Image, ImageCms, ImageDraw
from pikepdf import Array, Dictionary, Name

SIZE = (1200, 800)


def photo():
    """Colored areas with fine noise, so it behaves like a photo and any color mistake shows."""
    image = Image.new("RGB", SIZE, "#d8b070")
    draw = ImageDraw.Draw(image)
    for box, color in {(0, 0, 400, 400): "#c02020", (400, 0, 800, 400): "#20a040", (800, 0, 1200, 400): "#2040c0", (0, 400, 400, 800): "#101010"}.items():
        draw.rectangle(box, fill=color)
    return Image.blend(image, Image.effect_noise(SIZE, 60).convert("RGB"), 0.15)


def jpg(image):
    data = io.BytesIO()
    image.save(data, "JPEG", quality=95)
    return data.getvalue()


def flate(image):
    return zlib.compress(image.tobytes())


def picture(pdf, kind):
    rgb = photo()
    gray, cmyk = rgb.convert("L"), rgb.convert("CMYK")
    negative = Image.eval(cmyk, lambda value: 255 - value)

    def make(data, space, method, bits=8, **more):
        return pdf.make_stream(data, Type=Name.XObject, Subtype=Name.Image, Width=SIZE[0], Height=SIZE[1], ColorSpace=space, BitsPerComponent=bits, Filter=method, **more)

    def oval(**more):
        mask = Image.new("L", SIZE, 0)
        ImageDraw.Draw(mask).ellipse((50, 50, SIZE[0] - 50, SIZE[1] - 50), fill=255)
        return make(flate(mask), Name.DeviceGray, Name.FlateDecode, **more)

    def profile():
        srgb = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
        return Array([Name.ICCBased, pdf.make_stream(srgb, N=3)])

    if kind == "jpx":
        data = io.BytesIO()
        rgb.save(data, "JPEG2000")
        return make(data.getvalue(), Name.DeviceRGB, Name.JPXDecode)
    if kind == "indexed":
        few = rgb.quantize(64)
        return make(flate(few), Array([Name.Indexed, Name.DeviceRGB, 63, pikepdf.String(bytes(few.getpalette()[:192]))]), Name.FlateDecode)
    return {
        "rgb jpg": lambda: make(jpg(rgb), Name.DeviceRGB, Name.DCTDecode),
        "rgb flate": lambda: make(flate(rgb), Name.DeviceRGB, Name.FlateDecode),
        "gray jpg": lambda: make(jpg(gray), Name.DeviceGray, Name.DCTDecode),
        "gray jpg, inverted": lambda: make(jpg(gray), Name.DeviceGray, Name.DCTDecode, Decode=Array([1, 0])),
        "gray flate, inverted": lambda: make(flate(gray), Name.DeviceGray, Name.FlateDecode, Decode=Array([1, 0])),
        "profile": lambda: make(flate(rgb), profile(), Name.FlateDecode),
        "cmyk jpg": lambda: make(jpg(negative), Name.DeviceCMYK, Name.DCTDecode),
        "cmyk jpg, inverted": lambda: make(jpg(cmyk), Name.DeviceCMYK, Name.DCTDecode, Decode=Array([1, 0] * 4)),
        "cmyk flate": lambda: make(flate(cmyk), Name.DeviceCMYK, Name.FlateDecode),
        "cmyk flate, inverted": lambda: make(flate(negative), Name.DeviceCMYK, Name.FlateDecode, Decode=Array([1, 0] * 4)),
        "soft edge": lambda: make(jpg(rgb), Name.DeviceRGB, Name.DCTDecode, SMask=oval()),
        "matte": lambda: make(flate(rgb), Name.DeviceRGB, Name.FlateDecode, SMask=oval(Matte=Array([0, 0, 0]))),
        "color key": lambda: make(flate(rgb), Name.DeviceRGB, Name.FlateDecode, Mask=Array([0, 60, 0, 60, 0, 60])),
        "one bit": lambda: make(flate(rgb.convert("1")), Name.DeviceGray, Name.FlateDecode, bits=1),
    }[kind]()


CHANGED = ["rgb jpg", "rgb flate", "gray jpg", "gray jpg, inverted", "gray flate, inverted", "profile", "cmyk jpg", "cmyk jpg, inverted", "cmyk flate", "cmyk flate, inverted", "soft edge", "jpx"]
LEFT_ALONE = ["matte", "color key", "indexed", "one bit"]


def add_page(pdf, image, matrix="300 0 0 200 50 50"):
    pdf.add_blank_page(page_size=(400, 300))
    page = pdf.pages[-1]
    page.Resources = Dictionary(XObject=Dictionary(I=pdf.make_indirect(image)))
    page.Contents = pdf.make_stream(f"0.8 1 0.8 rg 0 0 400 300 re f q {matrix} cm /I Do Q".encode())
    return page


def write(path, *kinds, **options):
    pdf = pikepdf.new()
    for kind in kinds:
        add_page(pdf, picture(pdf, kind))
    pdf.save(path, **options)
    return path

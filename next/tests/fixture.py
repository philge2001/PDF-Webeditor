"""Generate and inspect the pilot PDF independently of the browser engines."""
from pathlib import Path
import sys

from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, NameObject, RectangleObject


def create(path):
    writer = PdfWriter()
    ink = DecodedStreamObject()
    # Full-page grey background and a black square ensure a blank canvas fails.
    ink.set_data(b"0.8 g 0 0 460 680 re f 0 g 80 500 100 100 re f")
    contents = writer._add_object(ink)
    for i in range(500):
        page = writer.add_blank_page(width=460, height=680)
        page[NameObject("/Contents")] = contents
        if i == 3:
            page.cropbox = RectangleObject((20, 30, 420, 630))
            page.rotate(90)
    writer.write(path)


def check(original, saved, *notes):
    # Incremental updates must retain the previous revision byte for byte.
    assert Path(saved).read_bytes().startswith(Path(original).read_bytes())
    reader = PdfReader(saved, strict=True)
    assert len(reader.pages) == 500
    page = reader.pages[3]
    assert page.rotation == 90
    assert list(page.cropbox) == [20, 30, 420, 630]
    assert len(page.annotations or []) == len(notes)
    for other in (reader.pages[0], reader.pages[499]):
        assert not other.annotations
    for ref, text, (x, y) in zip(page.annotations, notes, [(160, 390), (260, 210)]):
        annot = ref.get_object()
        assert annot["/Subtype"] == "/Text"
        assert annot["/Contents"] == text
        x1, y1, x2, y2 = annot["/Rect"]
        # On the clockwise-rotated crop, screen x advances PDF y, screen y advances PDF x.
        # Click at (60%, 35%) maps to (20 + 400 * .35, 30 + 600 * .60).
        assert x1 - 2 <= x <= x2 + 2 and y1 - 2 <= y <= y2 + 2, annot["/Rect"]


if __name__ == "__main__":
    if sys.argv[1] == "create":
        create(sys.argv[2])
    else:
        check(*sys.argv[2:])

"""Turn a picture into a compact, pure-vector SVG the backdrop accepts (no images, no XML declaration).

usage: vectorize.py <in> <out.svg> <rotate_ccw_degrees> <target_chars>
Tries a grid of settings and keeps the most detailed result that fits under the target.
"""
import io
import re
import sys

import vtracer
from PIL import Image, ImageFilter

src, out, rot, target = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
img = Image.open(src).convert("RGB")
if rot:
    img = img.rotate(rot, expand=True)


def trace(width, prec, layer, speckle, smooth):
    h = round(img.height * width / img.width)
    small = img.resize((width, h), Image.LANCZOS)
    if smooth:
        small = small.filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.GaussianBlur(smooth))
    buf = io.BytesIO()
    small.save(buf, format="PNG")
    cfg = vtracer.Config(
        hierarchical="stacked", mode="spline", filter_speckle=speckle, color_precision=prec,
        layer_difference=layer, corner_threshold=60, length_threshold=4.0, max_iterations=10,
        splice_threshold=45, path_precision=1,
    )
    svg = vtracer.convert_bytes(buf.getvalue(), cfg, format="png")
    body = svg[svg.index("<path"):svg.rindex("</svg>")]
    body = re.sub(r"\s+", " ", body).replace("/> <", "/><").replace(" />", "/>")
    body = re.sub(r'(\d)\.0\b', r'\1', body)
    head = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {h}" '
            f'preserveAspectRatio="xMidYMid slice">')
    return head + body + "</svg>", width, h


best = None
for width in (960, 840, 720):
    for prec, layer, speckle in ((6, 22, 12), (6, 26, 14), (5, 20, 10), (5, 24, 10), (5, 28, 12)):
        for smooth in (0,):
            doc, w, h = trace(width, prec, layer, speckle, smooth)
            fits = len(doc) <= target
            print(f"w={width} prec={prec} layer={layer} speck={speckle} smooth={smooth}: {len(doc)} {'fits' if fits else ''}")
            if fits and (best is None or len(doc) > len(best[0])):
                best = (doc, w, h)
if best is None:
    sys.exit("nothing fit")
with open(out, "w", encoding="utf-8") as f:
    f.write(best[0])
print("chosen", best[1], best[2], len(best[0]))

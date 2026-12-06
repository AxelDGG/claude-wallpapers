"""Posterize then trace: reduce to an adaptive palette (keeps gradients as bands), clean up noise, trace each color.
usage: poster.py <in> <out.svg> <rotate_ccw> <target_chars>"""
import io, re, sys
import vtracer
from PIL import Image, ImageFilter

src, out, rot, target = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
img = Image.open(src).convert("RGB")
if rot:
    img = img.rotate(rot, expand=True)

def trace(width, colors, median, speckle):
    h = round(img.height * width / img.width)
    small = img.resize((width, h), Image.LANCZOS).filter(ImageFilter.MedianFilter(median))
    q = small.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    q = q.convert("RGB").filter(ImageFilter.ModeFilter(5))
    buf = io.BytesIO(); q.save(buf, format="PNG")
    cfg = vtracer.Config(hierarchical="stacked", mode="spline", filter_speckle=speckle, color_precision=8,
                         layer_difference=1, corner_threshold=60, length_threshold=4.0, max_iterations=10,
                         splice_threshold=45, path_precision=1)
    svg = vtracer.convert_bytes(buf.getvalue(), cfg, format="png")
    body = svg[svg.index("<path"):svg.rindex("</svg>")]
    body = re.sub(r"\s+", " ", body).replace("/> <", "/><").replace(" />", "/>")
    body = re.sub(r'(\d)\.0\b', r'\1', body)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {h}" preserveAspectRatio="xMidYMid slice">'
            + body + "</svg>")

best = None
for width in (720, 600, 480):
    for colors, median, speckle in ((28, 5, 10), (22, 5, 12), (18, 5, 14), (14, 7, 16), (10, 7, 20)):
        doc = trace(width, colors, median, speckle)
        fits = len(doc) <= target
        print(f"w={width} colors={colors} median={median} speck={speckle}: {len(doc)} {'fits' if fits else ''}", flush=True)
        if fits and (best is None or len(doc) > len(best)):
            best = doc
        if fits:
            break
if best is None:
    sys.exit("nothing fit")
open(out, "w", encoding="utf-8").write(best)
print("chosen", len(best))

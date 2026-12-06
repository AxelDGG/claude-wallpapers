"""Shared helpers: trace masked parts of a picture into compact vector layers that the backdrop accepts."""
import re

import vtracer
from PIL import Image, ImageFilter


def mask_from(img, test, box=None):
    """L mask of pixels where test((x, y), (r, g, b)) holds, inside box (x0, y0, x1, y1) or everywhere."""
    W, H = img.size
    m = Image.new("L", (W, H), 0)
    mp, px = m.load(), img.load()
    x0, y0, x1, y1 = box or (0, 0, W, H)
    for y in range(max(0, y0), min(H, y1)):
        for x in range(max(0, x0), min(W, x1)):
            if test(x, y, px[x, y]):
                mp[x, y] = 255
    return m


def clean(mask, open_=3, close=3):
    if open_:
        mask = mask.filter(ImageFilter.MinFilter(open_)).filter(ImageFilter.MaxFilter(open_))
    if close:
        mask = mask.filter(ImageFilter.MaxFilter(close)).filter(ImageFilter.MinFilter(close))
    return mask


def _rgba(img, mask, scale, poster):
    W, H = img.size
    w, h = round(W * scale), round(H * scale)
    im = img.resize((w, h), Image.LANCZOS)
    if poster:
        colors, median = poster
        im = im.filter(ImageFilter.MedianFilter(median))
        im = im.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGB")
        im = im.filter(ImageFilter.ModeFilter(5))
    im = im.convert("RGBA")
    if mask is not None:
        m = mask.resize((w, h), Image.BILINEAR).filter(ImageFilter.GaussianBlur(max(0.6, 1.0 * scale)))
        im.putalpha(m.point(lambda v: 255 if v > 110 else 0))
    return im, w, h


def _trace(im, w, h, prec, layer, speckle, poster):
    cfg = vtracer.Config(
        hierarchical="stacked", mode="spline", filter_speckle=speckle,
        color_precision=8 if poster else prec, layer_difference=1 if poster else layer,
        corner_threshold=90, length_threshold=6.0, max_iterations=10, splice_threshold=45, path_precision=1,
    )
    svg = vtracer.convert_pixels(im.tobytes(), w, h, cfg)
    if "<path" not in svg:
        return []
    body = svg[svg.index("<path"):svg.rindex("</svg>")]
    body = re.sub(r"\s+", " ", body).replace("/> <", "/><").replace(" />", "/>")
    body = re.sub(r"(\d)\.0\b", r"\1", body)
    return re.findall(r"<path[^>]*/>", body)


def fit(name, img, mask, scale, target, grid, poster_grid=None):
    """Try settings finest to coarsest; return (svg_group, size). Grid items are (prec, layer, speckle);
    with poster_grid, items are (colors, median, speckle) and colours are quantized first."""
    tries = [(g, None) for g in grid] if poster_grid is None else [((0, 0, g[2]), (g[0], g[1])) for g in poster_grid]
    last = None
    for (prec, layer, speckle), poster in tries:
        im, w, h = _rgba(img, mask, scale, poster)
        paths = _trace(im, w, h, prec, layer, speckle, poster is not None)
        size = sum(len(p) for p in paths)
        print(f"  {name}: scale={scale} {'poster=' + str(poster) if poster else f'prec={prec} layer={layer}'} speck={speckle}: {size}", flush=True)
        last = paths
        if size <= target:
            break
    else:
        print(f"  {name}: nothing under {target}, keeping the coarsest")
    inner = "".join(last)
    return f'<g transform="scale({1 / scale:g})">{inner}</g>', len(inner)


def sky_stops(img, rows, test):
    """Gradient stops from the average of pixels passing test, row band by row band."""
    W, H = img.size
    px = img.load()
    out = []
    for y0, y1 in rows:
        acc = [0, 0, 0, 0]
        for y in range(y0, y1, 3):
            for x in range(0, W, 5):
                p = px[x, y]
                if test(x, y, p):
                    acc[0] += p[0]; acc[1] += p[1]; acc[2] += p[2]; acc[3] += 1
        if acc[3]:
            c = tuple(v // acc[3] for v in acc[:3])
            out.append(((y0 + y1) / 2 / H, "#%02x%02x%02x" % c))
    return "".join(f'<stop offset="{o:.3f}" stop-color="{c}"/>' for o, c in out)


def head(W, H):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice">'


def check(doc):
    for bad in ("<?", "href", "data:", "<image", "foreignObject", "\\"):
        assert bad not in doc, bad
    return doc

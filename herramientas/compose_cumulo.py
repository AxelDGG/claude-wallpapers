"""Cumulo backdrop from the person's picture, in three layers so the clouds can move:
  1. sky: a smooth gradient sampled from the picture (static)
  2. clouds + contrails: traced from the picture with sky and foreground removed, the gap behind the
     characters filled with nearby cloud colour so nothing opens up as the clouds drift (animated)
  3. foreground: ground, fence and the two characters, traced at full resolution (static, on top)
usage: compose_cumulo.py <in> <out.svg> [cloud_target] [fg_target]
"""
import io
import re
import sys

import vtracer
from PIL import Image, ImageChops, ImageFilter

src, out = sys.argv[1], sys.argv[2]
CT = int(sys.argv[3]) if len(sys.argv) > 3 else 68000
FT = int(sys.argv[4]) if len(sys.argv) > 4 else 36000
img = Image.open(src).convert("RGB")
W, H = img.size  # 1200 x 564
HORIZON = 512
CHAR = (532, 372, 634, 548)  # box around the two characters and the staff


def is_sky(p):
    r, g, b = p
    return b > 150 and r < 90 and b - r > 90


def is_cloud(p):
    r, g, b = p
    avg = (r + g + b) / 3
    return (avg > 140 and b - r > 18) or avg > 212


px = img.load()
fg = Image.new("L", (W, H), 0)
fgp = fg.load()
for y in range(H):
    for x in range(W):
        p = px[x, y]
        if y > HORIZON:
            fgp[x, y] = 255
        elif y > 430 and not is_sky(p) and not is_cloud(p) and (sum(p) / 3 < 120):
            fgp[x, y] = 255  # fence posts and dark ground bits
        elif CHAR[0] <= x <= CHAR[2] and CHAR[1] <= y <= CHAR[3] and not is_sky(p) and not is_cloud(p):
            fgp[x, y] = 255
fg = fg.filter(ImageFilter.MaxFilter(3))

# cloud mask: cloudy pixels above the horizon, not foreground
cl = Image.new("L", (W, H), 0)
clp = cl.load()
for y in range(HORIZON + 6):
    for x in range(W):
        if is_cloud(px[x, y]) and fgp[x, y] == 0:
            clp[x, y] = 255
cl = cl.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))  # drop specks

# fill the foreground gap inside clouds with nearby cloud colour (normalised convolution)
cl_f = cl.point(lambda v: 255 if v else 0)
num = Image.composite(img, Image.new("RGB", (W, H)), cl_f)
filled = img.copy()
for radius in (6, 14, 30):
    nb = num.filter(ImageFilter.BoxBlur(radius))
    db = cl_f.filter(ImageFilter.BoxBlur(radius))
    nbp, dbp, fp = nb.load(), db.load(), filled.load()
    for y in range(CHAR[1] - 10, min(H, HORIZON + 6)):
        for x in range(CHAR[0] - 10, CHAR[2] + 10):
            if fgp[x, y] and dbp[x, y] > 20:
                d = dbp[x, y] / 255
                fp[x, y] = tuple(min(255, int(c / d)) for c in nbp[x, y])
# where the characters stand inside a cloud, treat the filled pixels as cloud too
box_cloud = Image.new("L", (W, H), 0)
bcp = box_cloud.load()
for y in range(CHAR[1], min(H, HORIZON + 6)):
    for x in range(CHAR[0], CHAR[2]):
        if fgp[x, y]:
            bcp[x, y] = 255
cl = ImageChops.lighter(cl, box_cloud)


def rgba(base, mask, scale):
    w, h = round(W * scale), round(H * scale)
    im = base.resize((w, h), Image.LANCZOS).convert("RGBA")
    m = mask.resize((w, h), Image.BILINEAR).filter(ImageFilter.GaussianBlur(1.2 * scale))
    im.putalpha(m.point(lambda v: 255 if v > 110 else 0))
    return im, w, h


def trace(im, w, h, prec, layer, speckle):
    cfg = vtracer.Config(hierarchical="stacked", mode="spline", filter_speckle=speckle, color_precision=prec,
                         layer_difference=layer, corner_threshold=90, length_threshold=6.0, max_iterations=10,
                         splice_threshold=45, path_precision=1)
    data = im.tobytes()
    svg = vtracer.convert_pixels(list(data), w, h, cfg) if False else vtracer.convert_pixels(data, w, h, cfg)
    if "<path" not in svg:
        return []
    body = svg[svg.index("<path"):svg.rindex("</svg>")]
    body = re.sub(r"\s+", " ", body).replace("/> <", "/><").replace(" />", "/>")
    body = re.sub(r"(\d)\.0\b", r"\1", body)
    return re.findall(r"<path[^>]*/>", body)


def best(im_mask_base, mask, scale, target, grid):
    im, w, h = rgba(im_mask_base, mask, scale)
    choice = None
    for prec, layer, speckle in grid:
        paths = trace(im, w, h, prec, layer, speckle)
        size = sum(len(p) for p in paths)
        print(f"  scale={scale} prec={prec} layer={layer} speck={speckle}: {size}", flush=True)
        if size <= target:
            choice = (paths, scale)
            break
    return choice


print("clouds")
grid = ((6, 18, 10), (6, 22, 12), (5, 20, 12), (5, 24, 14), (5, 28, 16), (4, 30, 18))
clouds = best(filled, cl, 0.8, CT, grid)
# split the foreground: the characters fine, the ground coarse
chm = Image.new("L", (W, H), 0)
chm.paste(fg.crop(CHAR), CHAR[:2])
# keep grass out of the characters' layer: it belongs to the coarse ground
chp = chm.load()
for y in range(CHAR[1], CHAR[3] + 1):
    for x in range(CHAR[0], CHAR[2] + 1):
        r, g_, b = px[x, y]
        if y > HORIZON - 4 and g_ > b + 15 and g_ >= r - 12:
            chp[x, y] = 0
chm = chm.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
gm = ImageChops.subtract(fg, chm)
print("characters")
chres = best(img, chm, 1.5, 45000, ((7, 8, 3), (6, 8, 3), (6, 12, 4), (6, 16, 5), (5, 16, 6), (5, 22, 8)))
print("ground")
gres = best(img, gm, 0.6, 14000, ((5, 20, 10), (5, 26, 14), (4, 30, 18), (4, 36, 24), (3, 40, 30)))
fgres = None if chres is None or gres is None else True
if clouds is None or fgres is None:
    sys.exit("did not fit")


def fill_of(p):
    m = re.search(r'fill="#([0-9A-Fa-f]{6})"', p)
    return tuple(int(m.group(1)[i:i + 2], 16) for i in (0, 2, 4)) if m else (0, 0, 0)


def bbox(p):
    m = re.search(r'translate\(([-\d.]+),([-\d.]+)\)', p)
    tx, ty = (float(m.group(1)), float(m.group(2))) if m else (0, 0)
    d = re.search(r' d="([^"]+)"', p).group(1)
    xs, ys = [], []
    cx = cy = 0.0
    for cmd, args in re.findall(r"([MmLlCcQqSsHhVvZz])([^MmLlCcQqSsHhVvZz]*)", d):
        nums = [float(v) for v in re.findall(r"-?\d*\.?\d+(?:e-?\d+)?", args)]
        if cmd in "Zz":
            continue
        if cmd in "Hh":
            for v in nums:
                cx = cx + v if cmd == "h" else v
                xs.append(cx); ys.append(cy)
            continue
        if cmd in "Vv":
            for v in nums:
                cy = cy + v if cmd == "v" else v
                xs.append(cx); ys.append(cy)
            continue
        step = {"M": 2, "L": 2, "C": 6, "Q": 4, "S": 4}[cmd.upper()]
        for i in range(0, len(nums) - step + 1, step):
            seg = nums[i:i + step]
            for j in range(0, step, 2):
                x, y = seg[j], seg[j + 1]
                if cmd.islower():
                    x, y = cx + x, cy + y
                xs.append(x); ys.append(y)
            ex, ey = seg[-2], seg[-1]
            cx, cy = (cx + ex, cy + ey) if cmd.islower() else (ex, ey)
    if not xs:
        return (0, 0, 0, 0)
    return (min(xs) + tx, min(ys) + ty, max(xs) + tx, max(ys) + ty)


# group the cloud paths in runs (keeping their order): contrails, upper tower, lower bank
cpaths, cscale = clouds
runs = []
for p in cpaths:
    x0, y0, x1, y1 = bbox(p)
    w, h = x1 - x0, y1 - y0
    if h < 14 * cscale and w > 30 * cscale:
        k = "e"
    elif (y0 + y1) / 2 < 300 * cscale:
        k = "a"
    else:
        k = "b"
    if runs and runs[-1][0] == k:
        runs[-1][1].append(p)
    else:
        runs.append((k, [p]))
cloud_svg = "".join(f'<g class="{k}">{"".join(ps)}</g>' for k, ps in runs)

# sky gradient sampled from columns of sky pixels
rows = []
for y in range(0, HORIZON, 24):
    acc = [0, 0, 0, 0]
    for x in range(0, W, 7):
        p = px[x, y]
        if is_sky(p):
            acc[0] += p[0]; acc[1] += p[1]; acc[2] += p[2]; acc[3] += 1
    if acc[3] > 5:
        rows.append((y, tuple(c // acc[3] for c in acc[:3])))
stops = "".join(f'<stop offset="{y / HORIZON:.2f}" stop-color="#{c[0]:02x}{c[1]:02x}{c[2]:02x}"/>' for y, c in rows[::3])
top_c = rows[0][1]
bot_c = rows[-1][1]

css = (
    ".a{animation:a 70s ease-in-out infinite alternate}"
    ".b{animation:b 52s ease-in-out infinite alternate}"
    ".e{animation:e 38s ease-in-out infinite alternate}"
    "@keyframes a{from{transform:translate(-9px,1px)}to{transform:translate(9px,-2px)}}"
    "@keyframes b{from{transform:translate(12px,0)}to{transform:translate(-12px,1px)}}"
    "@keyframes e{from{transform:translate(-22px,3px)}to{transform:translate(22px,-3px)}}"
)
k_c = 1 / cscale
fpaths = [f'<g transform="scale({1 / gres[1]:g})">' + "".join(gres[0]) + "</g>",
          f'<g transform="scale({1 / chres[1]:g})">' + "".join(chres[0]) + "</g>"]
doc = (
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice">'
    f'<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1">{stops}</linearGradient></defs>'
    f"<style>{css}</style>"
    f'<rect x="-40" y="-40" width="{W + 80}" height="{H + 80}" fill="url(#s)"/>'
    f'<g transform="scale({k_c:g})">{cloud_svg}</g>'
    f'<g>{"".join(fpaths)}</g>'
    "</svg>"
)
open(out, "w", encoding="utf-8").write(doc)
print("total", len(doc), "cloud runs", len(runs), "sky", top_c, bot_c)

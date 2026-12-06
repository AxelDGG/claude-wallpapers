"""Trigal backdrop from the person's picture (rotated upright), in layers:
  1. the whole picture, posterized and coarse (static)
  2. the wheat field below the horizon, swaying gently
  3. the girl, traced finely, on top
  4. light of our own over it all: a breathing sun glow, slow rays, and seeds drifting on the wind
usage: compose_trigal.py <in> <out.svg>
"""
import math
import random
import sys

from PIL import Image

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from layers import check, clean, fit, head, mask_from

src, out = sys.argv[1], sys.argv[2]
img = Image.open(src).convert("RGB").rotate(90, expand=True)
W, H = img.size  # 1472 x 736
SUN = (925, 315)
CHAR = (630, 300, 790, 500)
rng = random.Random(4)


def horizon(x):
    return 418 + 6 * math.sin(x / 90)


def is_char(x, y, p):
    r, g, b = p
    bright = (r + g + b) / 3
    if y > 478:
        return False
    purple = b > 70 and b > g - 45 and bright < 215
    reddish = r > 180 and g < 150 and b > 70
    return purple or reddish


wheat = mask_from(img, lambda x, y, p: y > horizon(x))
girl = clean(mask_from(img, is_char, CHAR), 3, 5)

print("background")
bg, n1 = fit("bg", img, None, 0.5, 44000, [], [(18, 5, 10), (16, 5, 12), (14, 5, 14), (12, 7, 16), (10, 7, 18)])
print("wheat")
wh, n2 = fit("wheat", img, wheat, 0.5, 30000, [], [(16, 5, 10), (14, 5, 12), (12, 5, 14), (10, 7, 16), (8, 7, 18)])
print("girl")
gl, n3 = fit("girl", img, girl, 1.5, 22000, [(7, 8, 3), (6, 10, 3), (6, 14, 4), (5, 16, 5), (5, 22, 6), (4, 28, 8)])

# our own light: rays from the sun, a soft glow, drifting seeds
rays = []
for k in range(12):
    a = k * 2 * math.pi / 12 + rng.uniform(-0.12, 0.12)
    L = rng.uniform(700, 1100)
    wdt = rng.uniform(0.025, 0.05)
    p1 = (SUN[0] + L * math.cos(a - wdt), SUN[1] + L * math.sin(a - wdt))
    p2 = (SUN[0] + L * math.cos(a + wdt), SUN[1] + L * math.sin(a + wdt))
    rays.append(f"M{SUN[0]} {SUN[1]}L{p1[0]:.0f} {p1[1]:.0f}L{p2[0]:.0f} {p2[1]:.0f}Z")
seeds = []
for i in range(18):
    x, y = rng.uniform(300, 1500), rng.uniform(60, 560)
    L = rng.uniform(8, 18)
    d = f"M{x:.0f} {y:.0f}l{L:.0f} {-L * 0.3:.0f}l{-L * 0.75:.0f} {L * 0.42:.0f}Z"
    seeds.append(f'<g class="sd" style="animation-delay:-{rng.uniform(0, 30):.1f}s;animation-duration:{rng.uniform(22, 38):.0f}s"><path d="{d}" fill="#fff4d0"/></g>')

css = (
    ".wh{transform-box:fill-box;transform-origin:50% 100%;animation:wh 7s ease-in-out infinite alternate}"
    "@keyframes wh{from{transform:skewX(-.9deg)}to{transform:skewX(1.1deg)}}"
    f".ry{{transform-box:view-box;transform-origin:{SUN[0]}px {SUN[1]}px;animation:ry 160s linear infinite}}"
    "@keyframes ry{to{transform:rotate(360deg)}}"
    ".gw{animation:gw 9s ease-in-out infinite alternate}@keyframes gw{from{opacity:.55}to{opacity:.9}}"
    ".sd{animation:sd 30s linear infinite}"
    "@keyframes sd{0%{transform:translate(0,0);opacity:0}10%{opacity:.9}85%{opacity:.8}100%{transform:translate(-460px,-150px);opacity:0}}"
)
defs = (
    '<radialGradient id="glow"><stop offset="0" stop-color="#fffef4" stop-opacity=".95"/>'
    '<stop offset=".18" stop-color="#fff3b8" stop-opacity=".6"/><stop offset=".5" stop-color="#ffc766" stop-opacity=".18"/>'
    '<stop offset="1" stop-color="#ffb347" stop-opacity="0"/></radialGradient>'
    '<radialGradient id="ray" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(925 315) scale(1000)">'
    '<stop offset="0" stop-color="#fff6d0" stop-opacity=".5"/><stop offset="1" stop-color="#fff6d0" stop-opacity="0"/></radialGradient>'
)
doc = (
    head(W, H) + f"<defs>{defs}</defs><style>{css}</style>"
    + bg
    + f'<g class="ry" opacity=".5"><path d="{"".join(rays)}" fill="url(#ray)"/></g>'
    + f'<circle class="gw" cx="{SUN[0]}" cy="{SUN[1]}" r="430" fill="url(#glow)"/>'
    + f'<g class="wh">{wh}</g>'
    + gl
    + "".join(seeds)
    + "</svg>"
)
open(out, "w", encoding="utf-8").write(check(doc))
print("total", len(doc), "parts", n1, n2, n3)

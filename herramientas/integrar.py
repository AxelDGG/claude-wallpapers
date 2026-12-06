"""Copy every finished backdrop in fondos/lote/<id>/ into the mod and regenerate hooks/lote.ts.

A backdrop counts as finished when its folder holds escena.svg (passing check(), under the limit) and meta.json.
usage: integrar.py [--only id1,id2]
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from layers import check  # noqa: E402

# Work folder lote/ next to herramientas/, and the plugin's hooks/ folder; both can be overridden.
LOTE = os.environ.get("LOTE_DIR", os.path.join(os.path.dirname(HERE), "lote"))
MOD = os.environ.get("MOD_HOOKS_DIR", os.path.join(os.path.dirname(HERE), "hooks"))
ORDER = ["shadow", "boticaria", "rezero", "frieren", "konosuba", "mushoku", "minecraft"]
LIMIT = 110000

only = None
if "--only" in sys.argv:
    only = set(sys.argv[sys.argv.index("--only") + 1].split(","))

os.makedirs(f"{MOD}/scenes/lote", exist_ok=True)
entries, skipped = [], []
for name in sorted(os.listdir(LOTE), key=lambda n: (ORDER.index(n.split("-")[0]) if n.split("-")[0] in ORDER else 99, n)):
    folder = os.path.join(LOTE, name)
    svg_p, meta_p = os.path.join(folder, "escena.svg"), os.path.join(folder, "meta.json")
    if only and name not in only:
        continue
    if not (os.path.isfile(svg_p) and os.path.isfile(meta_p)):
        skipped.append((name, "missing escena.svg or meta.json"))
        continue
    svg = open(svg_p, encoding="utf-8").read()
    try:
        check(svg)
        assert len(svg) <= LIMIT, f"{len(svg)} chars"
        assert svg.startswith("<svg"), "does not start with <svg"
        meta = json.load(open(meta_p, encoding="utf-8"))
        assert meta["window"] in ("light", "dark")
    except Exception as error:  # report and leave this one out
        skipped.append((name, str(error)))
        continue
    ident = re.sub(r"[^a-z0-9-]", "-", name.lower())
    const = "S_" + ident.upper().replace("-", "_")
    with open(f"{MOD}/scenes/lote/{ident}.ts", "w", encoding="utf-8") as f:
        f.write(f"// Vector backdrop made from the person's chosen wallpaper ({name}).\nexport const {const} = {json.dumps(svg, ensure_ascii=False)}\n")
    entries.append((ident, const, name.split("-")[0], meta))

head = open(f"{MOD}/lote.ts", encoding="utf-8").read().split("export const LOTE")[0]
head = re.sub(r"\nimport \{ S_[^\n]*", "", head)
imports = "".join(f"import {{ {c} }} from './scenes/lote/{i}'\n" for i, c, _, _ in entries)
rows = []
for ident, const, anime, meta in entries:
    row = dict(id=ident, anime=anime, title=meta.get("title", ident), blurb=meta.get("blurb", ""), glass=meta["glass"],
               window=meta["window"], anchors=meta["anchors"], roles=meta["roles"])
    body = json.dumps(row, ensure_ascii=False, indent=2)
    rows.append(body[:-2] + f',\n  "svg": {const}\n}}')
head = head.rstrip("\n") + "\n" + imports + "\n"
with open(f"{MOD}/lote.ts", "w", encoding="utf-8") as f:
    f.write(head + "export const LOTE: readonly EscenaDef[] = [\n" + ",\n".join(rows) + "\n]\n")
print("integrated", len(entries), [e[0] for e in entries])
for name, why in skipped:
    print("skipped", name, "-", why)

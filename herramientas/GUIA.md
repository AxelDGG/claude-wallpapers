# Guide: turning a wallpaper into an animated backdrop

These backdrops are for this plugin, which shows them behind the chat in the Claude desktop app. Use your own pictures, or ones whose licence lets you adapt them. Scenes made from other people's art are for personal use only: keep them out of the repo (`lote/` and `hooks/scenes/lote/` are git-ignored).

## Hard rules for the app

- This build of the app **refuses raster images**. The scene must be pure SVG: no `<image>`, `data:`, `href`, `foreignObject`, fonts, `<?` or backslashes. Run `herramientas/layers.py` `check(doc)`.
- The root element is `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 W H" preserveAspectRatio="xMidYMid slice">`.
- **At most 105,000 characters** for the whole document (the hard limit is 131,072).
- Motion is CSS inside one `<style>`, and it must be **slow and gentle**. Nothing may flash or swing brightness more than about 3 times a second, or the app freezes the scene.
  - Animate `transform` and `opacity` on `<g>` wrappers. A CSS transform replaces a path's own `transform` attribute, so wrap the path instead of animating it.
  - Give every moving part a sensible resting position, because people with reduced motion see the still frame.

## Layout: characters go on the SIDES (the user's rule)

- The user's window is 1919x1079 (16:9).
  - A sidebar covers the left ~270 px.
  - The chat column runs down the middle (about x 700–1480).
  - The message box sits at the bottom center.
- **The main character belongs in the right strip**: screen x about 1500–1919. They must be fully visible there, never hidden behind the chat.
- With `xMidYMid slice` on a 16:9 window, the part of the picture you see depends on its aspect ratio. For a 16:9 picture it is the whole width. Map the screen strip into picture coordinates.
- If the character is in the middle or on the left, use one of these:
  - **(a)** Mirror the whole picture. Do this only if the picture has no text or logos, or once you have removed them.
  - **(b)** Cut the character out (`cv2.grabCut` seeded with a box, then refined), inpaint the hole (`cv2.inpaint` Telea, plus a smooth fill), and place them scaled in the right strip.
- If the picture is a crowd or a close-up with no free space, keep its composition, align or crop it so the most important face sits on the right, and raise the glass opacity (about 0.65–0.75) so the chat stays readable.
- **Plain or white backgrounds** (chibi or sticker style): make the background a simple gradient or flat shape and put the character on the right. These are cheap, so spend the budget on the character.

## How to vectorize well (lessons learned)

Use a Python venv with pillow, vtracer and opencv-python-headless. Add your script's folder to `sys.path`.

- Read the reference first: `fondos/frieren-b/` (its `notas.md` and its scripts `s1`…`s7`, `compose.py`, `trace2.py`).
- **Build the scene in layers:**
  - A coarse, posterized background.
  - A separate moving layer, such as clouds, stars, petals or light. Fill the area behind it so no holes open as it moves.
  - The character, traced in high detail, on top.
- **vtracer:** use `vtracer.Config(...)` and `vtracer.convert_pixels(rgba_bytes, w, h, cfg)`. Transparent pixels are skipped, so one masked area can be traced at a time.
  - **Polygon mode with integer coordinates costs about half as much as spline mode.** Spline costs roughly twice as much at the same quality.
  - Flatten noise with a mean-shift or bilateral filter before tracing.
- **Posterize** (quantize to 10–22 colours) large areas with gradients. vtracer's own clustering can merge whole areas into one grey shape.
- **Characters:** trace them from a crop upscaled 1.5–3x. Use a k-means palette taken from the character's pixels only. Smooth the mask (blur and threshold). Give faces extra budget: a small separate face patch traced at a higher scale works well.
- **Typical budget:** character 45–70k, background 15–30k, moving layer 5–25k.
- **Render** with `sh herramientas/render.sh escena.svg preview.png`, which takes a 1600x1000 headless Chrome screenshot. Make a 1919x1079 one too, as `fondos/frieren-b/render1919.sh` does, and look at both. Iterate until the character is clean (no smudges or halos) and sits in the right strip.

## Matching app colours

Write `meta.json` in the same shape as `fondos/lote-meta-ejemplo.json`:

- `window`: `light` or `dark`, depending on the picture's overall brightness behind the chat.
- `glass`: `{ blur, tint, opacity }`.
  - `tint` is a raw hex colour taken from the picture.
  - `opacity` is 0.45–0.75, higher when the picture is busy behind the chat column.
- `anchors`:
  - In light mode, `surface-0` is the darkest surface, then 1, then 2 (lighter), and **surface-3 must equal surface-2**.
  - In dark mode, `surface-0` is the darkest and each later surface is equal or lighter. Keep surface-3 close to surface-0.
  - `text-primary` should be about 7:1 or better on the surfaces, and `text-muted` about 4.5:1 on surface-0.
- `roles`: accent, danger (a red), success (a green), warning (an amber), pro (a purple-ish). Take them from the picture, tuned so they read on the surfaces.
- `blurb`: one line in **Spanish** about what is shown and what moves.
- `title`: short, in Spanish.

Run `node fondos/herramientas/checkcolors.mjs meta.json`. It must print `OK`. If it prints a line beginning "Desktop won't paint", adjust the colours.

## Deliverables, per picture

Put these in `fondos/lote/<anime>-<NN>/`:

- `escena.svg`
- `preview-1919.png`
- `meta.json`

Work only in your own folders. Do not edit `herramientas/`, `frieren-b/` or the plugin's `hooks/` folder; copy files instead.

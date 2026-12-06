# Guide: turning a picture into an animated SVG wallpaper

The wallpapers are pure-SVG animated scenes shown behind the chat in the (unofficial) Claude desktop app. Each one lives in `wallpapers/<id>/scene.svg` + `meta.json`.

**Licensing:** use your own pictures, or ones whose license allows adaptation. Do not publish scenes traced from art you have no right to adapt.

## Requirements

- Python 3 venv with `pillow`, `vtracer`, `opencv-python-headless` (`pip install pillow vtracer opencv-python-headless`)
- Node 22 (for `checkcolors.mjs` and `scripts/build.mjs`)
- Google Chrome (for `render.sh`; set `CHROME=` if it is not in the default Windows path)

## Hard rules for scenes

The app refuses raster images. The scene must be pure SVG:

- Starts with `<svg`, root is `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 W H" preserveAspectRatio="xMidYMid slice">`.
- None of: `<?`, `href`, `data:`, `<image`, `foreignObject`, a backslash (`layers.check(doc)` tests this).
- **At most 120,000 characters** (aim for ~105,000 to keep headroom).
- Motion is CSS in one `<style>`, **slow and gentle**. Nothing may flash or swing brightness more than ~3 times a second, or the app freezes the scene.
  - Animate `transform` and `opacity` on `<g>` wrappers. A CSS transform replaces a path's own `transform` attribute, so wrap the path instead.
  - Give every moving part a sensible resting position: with reduced motion people see the still frame.

## Layout

The target window is 1919×1079 (16:9). A sidebar covers the left ~270 px, the chat column runs down the middle (about x 700–1480), the message box sits bottom center.

- **The main character goes in the right strip, screen x ≈ 1500–1919**, fully visible, never behind the chat.
- With `xMidYMid slice` the visible part depends on the picture's aspect ratio (a 16:9 picture shows entirely). Map the screen strip to picture coordinates.
- Character in the middle or on the left? Either **(a)** mirror the picture (only if it has no text/logos), or **(b)** cut the character out (`cv2.grabCut` seeded with a box), inpaint the hole (`cv2.inpaint` Telea plus a smooth fill) and place it scaled in the right strip.
- Crowd or close-up with no free space: keep the composition, align it so the key face is on the right, and raise glass opacity (0.65–0.75).
- Plain/white backgrounds (chibi, stickers): use a gradient or flat shapes and spend the budget on the character.

## Vectorizing: lessons learned

- **Build in layers:** a coarse posterized background; a separate moving layer (clouds, stars, petals, light) with the area behind it filled so no holes open as it moves; the character traced finely on top.
- `layers.py` has the helpers (`mask_from`, `clean`, `fit`, `sky_stops`, `head`, `check`). `fit` tries settings from fine to coarse until a size target is met. `compose_cumulo.py` and `compose_trigal.py` are **worked examples** (hard-coded coordinates for specific pictures): copy and adapt, don't run as-is. `vectorize.py` and `poster.py` are one-shot whole-picture tracers (`poster.py <in> <out.svg> <rotate_ccw> <target_chars>`).
- vtracer: `vtracer.Config(...)` + `vtracer.convert_pixels(rgba_bytes, w, h, cfg)`. Transparent pixels are skipped, so you can trace one masked area at a time.
- **Polygon mode with integer coordinates costs about half of spline mode** at similar quality. Flatten noise first (mean-shift or bilateral filter).
- **Posterize** (10–22 colors) large gradient areas first; vtracer's own clustering can merge whole areas into one grey shape.
- **Characters:** trace from a crop upscaled 1.5–3×, with a k-means palette from the character's pixels only, and a smoothed mask (blur + threshold). Give faces extra budget: a small separate face patch traced at a higher scale works well.
- **Typical budget:** character 45–70k, background 15–30k, moving layer 5–25k chars.
- Iterate until the character is clean (no smudges or halos) and sits in the right strip.

## Colors and meta.json

Copy `tools/meta-example.json`:

```
{ id, group, title, blurb, window: "light"|"dark",
  glass: { blur, tint, opacity },
  anchors: { surface-0..surface-3, text-primary, text-secondary, text-muted },
  roles: { accent, danger, success, warning, pro } }
```

- `window`: `light` or `dark`, by the picture's overall brightness behind the chat.
- `glass`: `tint` is a raw `#rrggbb` taken from the picture; `opacity` 0.45–0.75, higher when the picture is busy behind the chat column.
- `anchors`: light mode: `surface-0` darkest, then 1, then 2 lighter, and **surface-3 must equal surface-2**. Dark mode: `surface-0` darkest, later surfaces equal or lighter, surface-3 close to surface-0. `text-primary` ≈ 7:1 or better on surfaces, `text-muted` ≈ 4.5:1 on surface-0.
- `roles`: take them from the picture, tuned to read on the surfaces (danger a red, success a green, warning an amber, pro purple-ish).
- `title` short, `blurb` one line on what is shown and what moves. `id` is sanitized to `[a-z0-9-]`; `group` must exist in `groups.json`.

## Step by step

1. **Make the scene** in a work folder outside `wallpapers/` (e.g. `work/my-id/`): `scene.svg` plus a draft `meta.json`.
2. **Check colors** (must print `OK`; a line starting "Desktop won't paint" means adjust the colors):
   `node tools/checkcolors.mjs work/my-id/meta.json`
3. **Preview** at both sizes and look at them:
   `sh tools/render.sh work/my-id/scene.svg work/my-id/preview.png`
   `sh tools/render.sh work/my-id/scene.svg work/my-id/preview-1919.png 1919x1079`
4. **Add it to the site** (validates with `layers.check`, size limit and required meta fields, then writes `wallpapers/<id>/`):
   `python tools/new_wallpaper.py work/my-id --group my-group` (add `--id`, `--force`, or `--out DIR` as needed)
5. **Build and validate everything:** `node scripts/build.mjs`

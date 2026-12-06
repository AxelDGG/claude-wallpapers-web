# claude-wallpapers-web

Gallery and catalog of animated SVG wallpapers for [`claude-wallpapers`](https://github.com/AxelDGG/claude-wallpapers), an **unofficial** plugin for the Claude desktop app. The plugin's `/wallpaper install <id>` command downloads scenes from this site.

The site is fully static: `scripts/build.mjs` validates every scene and writes `public/` (a `catalog.json`, the SVG files and the gallery page). No dependencies besides Node 22+.

## Layout

```
wallpapers/<id>/scene.svg   the animated scene
wallpapers/<id>/meta.json   metadata (see below)
groups.json                 [{ "id", "label" }] in display order
site/                       gallery (index.html, style.css, app.js, favicon.svg)
scripts/build.mjs           validate + build
tools/                      vectorizing / color helpers (make-colors.js, checkcolors.mjs, ...)
public/                     build output (git-ignored)
```

## Adding a wallpaper

1. Create `wallpapers/<id>/` — the id is lowercase letters, digits and dashes (`^[a-z0-9-]+$`) and must equal the folder name.
2. Put the scene in `scene.svg` and describe it in `meta.json`:

```json
{
  "id": "my-scene",
  "group": "nature",
  "title": "My scene",
  "blurb": "One-line description.",
  "window": "light",
  "glass": { "blur": 24, "tint": "#ffffff", "opacity": 0.6 },
  "anchors": {
    "surface-0": "#…", "surface-1": "#…", "surface-2": "#…", "surface-3": "#…",
    "text-primary": "#…", "text-secondary": "#…", "text-muted": "#…"
  },
  "roles": { "accent": "#…", "danger": "#…", "success": "#…", "warning": "#…", "pro": "#…" }
}
```

   `group` must exist in `groups.json`; `window` is `"light"` or `"dark"`.
3. Scene rules: starts with `<svg`; at most 120,000 characters; none of `<?`, `href`, `data:`, `<image`, `foreignObject` or a backslash; and the colors must pass `makeColors` from `tools/make-colors.js` (no problem starting with "Desktop won't paint"). Check colors alone with `node tools/checkcolors.mjs wallpapers/<id>/meta.json`.
4. Run `npm run build` (or `node scripts/build.mjs`). Any invalid scene is reported with its folder and reasons, and the build exits with code 1.

## Local preview

```
npm run build
npm run preview      # http://localhost:8080
```

`preview` uses Python's `http.server`. For testing with another folder set `WALLPAPERS_DIR` and/or `GROUPS_FILE` before building.

## Deploy on Vercel

Import the repository in Vercel. `vercel.json` already sets the build command (`node scripts/build.mjs`) and output directory (`public`), so no framework preset is needed. `/catalog.json` is served with `max-age=300`, `/wallpapers/*` with a long cache, both with `Access-Control-Allow-Origin: *`.

## Catalog format

`catalog.json` = `{ version: 1, updated, groups: [{ id, label }], wallpapers: [{ id, group, title, blurb, window, glass, anchors, roles, file, chars, sha256 }] }`. `file` is relative to the site root (`wallpapers/<id>.svg`) and `sha256` is the hash of the SVG text.

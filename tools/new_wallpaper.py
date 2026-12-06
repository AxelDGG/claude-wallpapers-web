"""Validate a finished work folder and add it to the site as wallpapers/<id>/{scene.svg,meta.json}.

Work folder contents:
  scene.svg  the finished pure-SVG scene (the older name escena.svg is also accepted)
  meta.json  draft meta, see tools/meta-example.json (id and group may be given here or on the command line)

usage: new_wallpaper.py <work_folder> [--id ID] [--group GROUP] [--out WALLPAPERS_DIR] [--force]
  --out    target wallpapers directory (default: <repo>/wallpapers)
  --force  overwrite an existing wallpapers/<id>/
"""
import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from layers import check  # noqa: E402

LIMIT = 120000
ANCHORS = ["surface-0", "surface-1", "surface-2", "surface-3", "text-primary", "text-secondary", "text-muted"]
ROLES = ["accent", "danger", "success", "warning", "pro"]
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def sanitize_id(raw):
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9-]", "-", str(raw).lower())).strip("-")


def validate(svg, meta):
    check(svg)
    assert svg.startswith("<svg"), "scene must start with <svg"
    assert len(svg) <= LIMIT, f"scene is {len(svg)} chars, limit {LIMIT}"
    for key in ("title", "blurb", "window", "glass", "anchors", "roles"):
        assert key in meta, f"meta is missing '{key}'"
    assert meta["window"] in ("light", "dark"), "window must be 'light' or 'dark'"
    for key in ("blur", "tint", "opacity"):
        assert key in meta["glass"], f"glass is missing '{key}'"
    assert isinstance(meta["glass"]["blur"], (int, float)), "glass.blur must be a number"
    assert isinstance(meta["glass"]["opacity"], (int, float)) and 0 <= meta["glass"]["opacity"] <= 1, "glass.opacity must be 0..1"
    assert HEX.match(str(meta["glass"]["tint"])), "glass.tint must be #rrggbb"
    for key in ANCHORS:
        assert HEX.match(str(meta["anchors"].get(key, ""))), f"anchors.{key} must be #rrggbb"
    for key in ROLES:
        assert HEX.match(str(meta["roles"].get(key, ""))), f"roles.{key} must be #rrggbb"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder")
    ap.add_argument("--id")
    ap.add_argument("--group")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(HERE), "wallpapers"))
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()

    svg_p = next((p for p in (os.path.join(a.folder, n) for n in ("scene.svg", "escena.svg")) if os.path.isfile(p)), None)
    meta_p = os.path.join(a.folder, "meta.json")
    if not svg_p or not os.path.isfile(meta_p):
        sys.exit(f"{a.folder} needs scene.svg and meta.json")
    svg = open(svg_p, encoding="utf-8").read()
    draft = json.load(open(meta_p, encoding="utf-8"))

    ident = sanitize_id(a.id or draft.get("id") or os.path.basename(os.path.abspath(a.folder)))
    group = sanitize_id(a.group or draft.get("group") or "")
    if not ident:
        sys.exit("empty id")
    if not group:
        sys.exit("a group is required (--group or meta.group)")
    try:
        validate(svg, draft)
    except (AssertionError, KeyError) as error:
        sys.exit(f"invalid: {error}")

    meta = dict(id=ident, group=group, title=draft["title"], blurb=draft["blurb"], window=draft["window"],
                glass=draft["glass"], anchors={k: draft["anchors"][k] for k in ANCHORS},
                roles={k: draft["roles"][k] for k in ROLES})
    target = os.path.join(a.out, ident)
    if os.path.exists(target) and not a.force:
        sys.exit(f"{target} exists (use --force to overwrite)")
    os.makedirs(target, exist_ok=True)
    with open(os.path.join(target, "scene.svg"), "w", encoding="utf-8", newline="\n") as f:
        f.write(svg)
    with open(os.path.join(target, "meta.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"wrote {target} ({len(svg)} chars). Make sure group '{group}' is listed in groups.json, then run: node scripts/build.mjs")


if __name__ == "__main__":
    main()

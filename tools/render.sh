#!/bin/sh
# usage: render.sh <scene.svg> <out.png> [1600x1000 | 1919x1079]
# Screenshots an SVG with headless Chrome. Default size 1600x1000; pass 1919x1079 for the real window size.
# Set CHROME to override the Chrome path.
size=${3:-1600x1000}
case "$size" in 1600x1000|1919x1079) ;; *) echo "size must be 1600x1000 or 1919x1079" >&2; exit 2;; esac
w=${size%x*}; h=${size#*x}
CHROME=${CHROME:-"/c/Program Files/Google/Chrome/Application/chrome.exe"}
d=$(cd "$(dirname "$1")" && pwd -W 2>/dev/null || pwd)
b=$(basename "$1" .svg)
out=$(cd "$(dirname "$2")" && pwd -W 2>/dev/null || pwd)/$(basename "$2")
tmp="$d/.render-$b.html"
printf '<html><body style="margin:0;overflow:hidden;width:%spx;height:%spx">' "$w" "$h" > "$tmp"
sed "s/<svg /<svg width=\"$w\" height=\"$h\" /" "$1" >> "$tmp"
printf '</body></html>' >> "$tmp"
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --screenshot="$out" --window-size="$w,$h" "file:///$tmp" >/dev/null 2>&1
rm -f "$tmp"
echo "wrote $out ($size)"

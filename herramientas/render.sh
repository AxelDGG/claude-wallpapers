#!/bin/sh
# render.sh <svg> <png> : screenshot an SVG at 1600x1000 with headless Chrome
d=$(cd "$(dirname "$1")" && pwd -W)
b=$(basename "$1" .svg)
printf '<html><body style="margin:0;overflow:hidden;width:1600px;height:1000px">' > "$b.html"
sed 's/<svg /<svg width="1600" height="1000" /' "$1" >> "$b.html"
printf '</body></html>' >> "$b.html"
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --hide-scrollbars --screenshot="$d/$2" --window-size=1600,1000 "file:///$d/$b.html" >/dev/null 2>&1

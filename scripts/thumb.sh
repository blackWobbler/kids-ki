#!/bin/sh
# Create small preview images that are safe to view in an AI agent chat.
#
# Full-size images read by an agent are embedded into the chat as base64 PNG
# (a 1600x900 WebP becomes ~1.5 MB). OpenRouter rejects requests above 8 MB of
# total input, which permanently breaks the thread. Always look at the outputs
# of this script instead of the original image files.
#
# Usage:
#   scripts/thumb.sh <image> [<image> ...]   one 512px JPEG per image
#   scripts/thumb.sh --sheet <image> ...     one contact sheet (6 columns, 200px tiles)
#
# Output goes to .thumbs/ in the project root (git-ignored), because agent
# file tools can only read files inside the project. Paths are printed.

set -eu

OUT="$(cd "$(dirname "$0")/.." && pwd)/.thumbs"
mkdir -p "$OUT"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "error: ffmpeg not found (brew install ffmpeg)" >&2
  exit 1
fi

if [ "$#" -eq 0 ]; then
  sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
fi

if [ "$1" = "--sheet" ]; then
  shift
  [ "$#" -gt 0 ] || { echo "error: --sheet needs at least one image" >&2; exit 1; }
  cols=6
  count=$#
  rows=$(( (count + cols - 1) / cols ))
  tmp=$(mktemp -d)
  i=0
  echo "Contact sheet order (left to right, top to bottom):"
  for f in "$@"; do
    i=$((i + 1))
    n=$(printf '%03d' "$i")
    ffmpeg -loglevel error -y -i "$f" \
      -vf "scale=200:113:force_original_aspect_ratio=decrease,pad=200:113:(ow-iw)/2:(oh-ih)/2:color=0x111113" \
      "$tmp/$n.png"
    echo "  $i. $(basename "$f")"
  done
  sheet="$OUT/sheet.jpg"
  ffmpeg -loglevel error -y -framerate 1 -i "$tmp/%03d.png" \
    -vf "tile=${cols}x${rows}:padding=4:margin=4:color=0x111113" \
    -frames:v 1 -q:v 5 "$sheet"
  rm -rf "$tmp"
  echo "$sheet"
  exit 0
fi

for f in "$@"; do
  name=$(basename "$f")
  name=${name%.*}
  out="$OUT/$name.jpg"
  ffmpeg -loglevel error -y -i "$f" \
    -vf "scale='min(512,iw)':-2" -q:v 5 "$out"
  echo "$out"
done

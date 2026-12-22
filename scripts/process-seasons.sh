#!/bin/sh
# Turn raw generated season images into the shipped transparent WebP files.
#
# Input:  incoming/*.jpeg|*.jpg|*.png, assigned to names by modification time
#         (oldest first), following the generation order in ORDER below.
# Output: assets/seasons/light/<name>.webp and assets/seasons/dark/<name>.webp,
#         512x512 with alpha, object centered (see scripts/cutout.swift).
#
# Usage: scripts/process-seasons.sh              process all images in incoming/
#        scripts/process-seasons.sh --dry-run    only print the file -> name mapping
#        scripts/process-seasons.sh --from N     process only from the N-th image (1-based)

set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IN="$ROOT/incoming"
OUT="$ROOT/assets/seasons"
BIN="$IN/.cutout"

# Generation order: light variant, then dark variant of the same motif.
# The advent wreaths were regenerated last, so they come at the end.
ORDER="christmas
newyear birthday nikolaus st-martin halloween
mothersday syttende-mai carneval easter 01-january
02-february 03-march 04-april 05-may 06-june
07-july 08-august 09-september 10-october 11-november
12-december
advent-4 advent-3 advent-2 advent-1"

DRY=0
FROM=1
case "${1:-}" in
  --dry-run) DRY=1 ;;
  --from) FROM="${2:?--from needs a number}" ;;
esac

if [ "$DRY" -eq 0 ]; then
  command -v cwebp >/dev/null 2>&1 || { echo "error: cwebp not found (brew install webp)" >&2; exit 1; }
  if [ ! -x "$BIN" ] || [ "$ROOT/scripts/cutout.swift" -nt "$BIN" ]; then
    swiftc -O "$ROOT/scripts/cutout.swift" -o "$BIN"
  fi
  mkdir -p "$OUT/light" "$OUT/dark"
fi

FILES="$(cd "$IN" && ls -tr | grep -iE '\.(jpe?g|png)$' || true)"
TMP="$IN/.tmp.png"
i=0
echo "$FILES" | while IFS= read -r f; do
  [ -n "$f" ] || continue
  n=$((i / 2 + 1))
  name="$(echo $ORDER | cut -d' ' -f"$n")"
  if [ -z "$name" ]; then
    echo "warning: more images than names, ignoring: $f" >&2
    i=$((i + 1))
    continue
  fi
  if [ $((i % 2)) -eq 0 ]; then variant=light; else variant=dark; fi
  if [ $((i + 1)) -lt "$FROM" ]; then
    i=$((i + 1))
    continue
  fi
  echo "$f -> $variant/$name.webp"
  if [ "$DRY" -eq 0 ]; then
    "$BIN" "$IN/$f" "$TMP" 512 0.06 >/dev/null
    cwebp -quiet -q 85 -alpha_q 100 -exact "$TMP" -o "$OUT/$variant/$name.webp"
  fi
  i=$((i + 1))
done
rm -f "$TMP"

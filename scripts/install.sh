#!/usr/bin/env bash
set -euo pipefail

SRC="${1:-https://github.com/phper666/opencode-session-notes.git}"
DEST="${OPENCODE_PLUGIN_DIR:-$HOME/.config/opencode/plugins/session-notes}"

if [ -d "$DEST/.git" ]; then
  git -C "$DEST" pull --ff-only
elif [ -e "$DEST" ]; then
  mv "$DEST" "$DEST.bak-$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$(dirname "$DEST")"
  git clone "$SRC" "$DEST"
else
  mkdir -p "$(dirname "$DEST")"
  git clone "$SRC" "$DEST"
fi

for f in plugin.toml init.js icons/logo.svg; do
  [ -f "$DEST/$f" ] || { echo "missing $f in $DEST" >&2; exit 1; }
done
if command -v node >/dev/null 2>&1; then
  node --check "$DEST/init.js"
fi
echo "Installed to $DEST"
echo "Open OpenCode Desktop -> Settings -> Extensions -> Plugins -> enable/approve Session Notes (notes)."

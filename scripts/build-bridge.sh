#!/usr/bin/env zsh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT_DIR/bridge/main.swift"
OUT="$ROOT_DIR/bin/calendar-meeting-notes-bridge"

mkdir -p "$ROOT_DIR/bin"
swiftc -O -target "$(uname -m)-apple-macosx14.0" -framework EventKit -framework Foundation -framework CryptoKit "$SRC" -o "$OUT"
chmod +x "$OUT"
echo "Built $OUT ($(du -h "$OUT" | awk '{print $1}'))"

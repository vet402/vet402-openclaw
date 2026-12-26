#!/bin/sh
# Installs the packed plugin into an empty HOME with the OpenClaw already in node_modules.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
OPENCLAW_BIN="${OPENCLAW_BIN:-$ROOT/node_modules/.bin/openclaw}"
HOME_DIR="$(mktemp -d)"
trap 'rm -rf "$HOME_DIR"' EXIT
export HOME="$HOME_DIR"
npm pack --pack-destination "$HOME_DIR" >/dev/null 2>&1
"$OPENCLAW_BIN" plugins install "npm-pack:$(ls "$HOME_DIR"/*.tgz)" --force --accept-capabilities
"$OPENCLAW_BIN" plugins doctor
"$OPENCLAW_BIN" plugins list 2>&1 | grep '│ vet402' | head -n 1

#!/bin/sh
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export OPENCLAW_BIN="${OPENCLAW_BIN:-$ROOT/node_modules/.bin/openclaw}"
if [ ! -x "$OPENCLAW_BIN" ]; then
  echo "missing openclaw binary; run npm install in repo first" >&2
  exit 1
fi
npm run sync-core
npm run build
TGZ_NAME="$(npm pack --pack-destination "$ROOT" 2>/dev/null | tail -1)"
export VET402_TGZ="$ROOT/$TGZ_NAME"
D="$(mktemp -d "${TMPDIR:-/tmp}/vet402-openclaw-e2e.XXXXXX")"
trap 'rm -f "$VET402_TGZ"; rm -rf "$D"' EXIT
trap 'exit 130' INT TERM HUP
export E2E_WORK="$D"
rm -rf "$ROOT/tests/e2e/.work"
node tests/e2e/run.mjs block tool
node tests/e2e/run.mjs block shell
node tests/e2e/run.mjs allow tool
node tests/e2e/run.mjs allow shell
node tests/e2e/run.mjs missing tool
node tests/e2e/run.mjs missing shell
node tests/e2e/run.mjs block mcp
node tests/e2e/run.mjs allow mcp
node tests/e2e/run.mjs missing mcp
node tests/e2e/run.mjs block codemode
node tests/e2e/run.mjs allow codemode
node tests/e2e/run.mjs missing codemode
node tests/e2e/run.mjs block automation
node tests/e2e/run.mjs allow automation
node tests/e2e/run.mjs block automation padded
node tests/e2e/run.mjs block automation dotted
node tests/e2e/run.mjs block automation text
node tests/e2e/run.mjs allow benign "git status"
node tests/e2e/run.mjs allow benign "npm test"
node tests/e2e/run.mjs allow benign "curl https://example.com"
node tests/e2e/run.mjs allow benign "docker compose up -d tempo"
echo "e2e: block=0 allow=1 missing=0 benign=0"
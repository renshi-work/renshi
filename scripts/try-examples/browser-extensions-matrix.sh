#!/usr/bin/env bash
# The walls matrix in the built app: `browser-extensions-walls.cjs` with Fake Vault's "Agents can use it" off, then on.
# Usage, after `pnpm build`: scripts/try-examples/browser-extensions-matrix.sh [out-folder]
# Each run checks its rows against the table in the check and writes <out>/walls-agents-{off,on}-verdict.json.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
out="${1:-$(mktemp -d)}"
mkdir -p "$out"
status=0
for agents in 0 1; do
  label="walls-agents-$([ "$agents" = 1 ] && echo on || echo off)"
  echo "== $label → $out/$label"
  RENSHI_TRY_WALLS=1 WALLS_AGENTS=$agents WALLS_LABEL=$label pnpm --silent try "$here/browser-extensions-walls.cjs" --timeout 420 --out "$out/$label" \
    > "$out/$label.log" 2>&1 || status=1
  grep -E '^\[(verdict|check)\]' "$out/$label.log" | tail -60
done
echo "== the matrix: $([ $status = 0 ] && echo 'as expected' || echo 'FAILED') ($out)"
exit $status

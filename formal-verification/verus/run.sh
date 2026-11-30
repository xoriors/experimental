#!/usr/bin/env bash
# Verify everything and run the demo. Needs a Verus binary and Z3 (see README).
#   VERUS=/path/to/verus ./run.sh       (default: `verus` on PATH)
set -euo pipefail
cd "$(dirname "$0")"
VERUS="${VERUS:-verus}"
echo "== verify + build the demo (expect 9 verified, 0 errors)"
"$VERUS" src/main.rs --compile -o "${TMPDIR:-/tmp}/verus-demo"
"${TMPDIR:-/tmp}/verus-demo"
echo
echo "== buggy variants (each MUST fail to verify)"
for f in buggy/*.rs; do
  if "$VERUS" --crate-type=lib "$f" >/dev/null 2>&1; then echo "UNEXPECTED: $f verified"; exit 1; fi
  echo "rejected: $f"
done

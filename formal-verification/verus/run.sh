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
check() { # file, expected diagnostic
  local out
  if out=$("$VERUS" --crate-type=lib "$1" 2>&1); then echo "UNEXPECTED: $1 verified"; exit 1; fi
  if ! grep -q "$2" <<<"$out"; then echo "FAILED for the wrong reason: $1"; echo "$out"; exit 1; fi
  echo "rejected ($2): $1"
}
check buggy/overflow_midpoint.rs "possible arithmetic underflow/overflow"
check buggy/off_by_one_search.rs "decreases not satisfied"

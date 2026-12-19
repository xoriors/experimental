#!/bin/bash
# check.sh: checks the specifications and their theorems with AnTT alone.
#
#   RATTLE_REPO=/path/to/rattle ./check.sh
#
# It needs no Rattle compiler, only the `antt` proof checker, which Cargo builds in a few minutes:
#
#   (cd "$RATTLE_REPO/antt" && cargo build --release -p antt)
#
# 1. ciphers/specs and ciphers/lemmas are laid out as the AnTT library that the Rattle compiler
#    would make of them, and every declaration has to be accepted, with no hole and no axiom.
# 2. Each file of mutants/ states something false. It is added to the library in turn, and the
#    checker has to refuse it. A mutant that is accepted fails this script.

set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
: "${RATTLE_REPO:?set RATTLE_REPO to a checkout of https://github.com/anthropics/rattle}"
lib=$RATTLE_REPO/antt/lib

antt=${ANTT:-}
for candidate in "$(command -v antt || true)" "$RATTLE_REPO/antt/target/release/antt" "$RATTLE_REPO/rattle/build/cargo/release/antt"; do
  [ -n "$antt" ] || { [ -x "$candidate" ] && antt=$candidate; } || true
done
[ -n "$antt" ] || { echo "error: no antt. Build it with: (cd $RATTLE_REPO/antt && cargo build --release -p antt)" >&2; exit 2; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export TERM=dumb

# lay_out FOLDER: the crate's specs/ is the library's root, and its lemmas/ are the modules below `Lemmas`.
lay_out() {
  mkdir -p "$1/src/Lemmas"
  cp -r "$here/ciphers/specs/." "$1/src/"
  cp -r "$here/ciphers/lemmas/." "$1/src/Lemmas/"
  printf '{"name": "Rattle-ciphers-specs", "mounts": {"std": "%s", "native": "%s/native", "Rattle.ciphers.specs": "."}, "native-extensions": ["nat"]}\n' \
    "$lib" "$lib" > "$1/antt-project.json"
}

echo "== specs and theorems"
lay_out "$work/library"
# --no-cache: every declaration is elaborated and checked in this run, AnTT's own library included.
(cd "$work/library" && "$antt" check --no-cache src) 2>&1 | tee "$work/log" | grep -E '^(src/[A-Za-z/]+\.antt: [0-9]+ declaration|antt-project.json: 1 library)' | sed -E 's/;.*//; s/, with [0-9]+ module.*//'
[ "${PIPESTATUS[0]}" = 0 ] || { cat "$work/log" >&2; echo "FAILED: the library was not accepted" >&2; exit 1; }
! grep -qE 'axiom|with holes \(' "$work/log" || { echo "FAILED: the library has a hole or an axiom" >&2; exit 1; }

echo "== mutants, each of which has to be refused"
failed=0
for mutant in "$here"/mutants/*.antt; do
  name=$(basename "$mutant" .antt)
  rm -rf "$work/mutant" && lay_out "$work/mutant"
  cp "$mutant" "$work/mutant/src/Lemmas/$name.antt"
  echo "pub mod $name" >> "$work/mutant/src/Lemmas.antt"
  status=0
  (cd "$work/mutant" && "$antt" check "src/Lemmas/$name.antt") > "$work/mutant.log" 2>&1 || status=$?
  # 1 is "refused". 0 would be a false theorem accepted, and 2 or 3 a broken mutant or a limit.
  if [ "$status" = 1 ] && grep -q '1 rejected' "$work/mutant.log"; then
    echo "refused   $name: $(grep -oE '^src/[^ ]+ [A-Za-z]+' "$work/mutant.log" | head -1 | sed 's/.* //')"
  else
    echo "NOT REFUSED (exit $status)   $name"; sed 's/^/    /' "$work/mutant.log" | cut -c1-300
    failed=1
  fi
done
[ "$failed" = 0 ] || { echo "FAILED: a mutant was not refused" >&2; exit 1; }
echo "ok"

#!/bin/bash
# check.sh: checks the specifications and their theorems with AnTT alone.
#
#   RATTLE_REPO=/path/to/rattle ./check.sh
#
# It needs no Rattle compiler, only the `antt` proof checker, which Cargo builds in about 20 minutes:
#
#   (cd "$RATTLE_REPO/antt" && cargo build --release -p antt)
#
# 1. ciphers/specs and ciphers/lemmas are laid out as the AnTT library that the Rattle compiler
#    would make of them. Every declaration has to be accepted. AnTT's exit status is the verdict:
#    it is 0 only if nothing is refused, nothing has a hole, and nothing rests on an axiom.
# 2. Each file of mutants/ states something false, and names in an `-- expect:` line the kind of
#    refusal that shows it. The checker has to refuse each one in that way. A mutant that is
#    accepted, or that fails for another reason such as a renamed import, fails this script.

set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
source "$here/find-antt.sh"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export TERM=dumb
cd "$work"

# The crate's specs/ is the library's root, and its lemmas/ are the modules below `Lemmas`.
mkdir -p src/Lemmas
cp -r "$here/ciphers/specs/." src/
cp -r "$here/ciphers/lemmas/." src/Lemmas/
printf '{"name": "Rattle-ciphers-specs", "mounts": {"std": "%s", "native": "%s/native", "Rattle.ciphers.specs": "."}, "native-extensions": ["nat"]}\n' \
  "$lib" "$lib" > antt-project.json

echo "== specs and theorems"
# --no-cache: every declaration is elaborated and checked in this run, AnTT's own library included.
if ! "$antt" check --no-cache src > library.log 2>&1; then
  cat library.log >&2
  echo "FAILED: the library was not accepted" >&2
  exit 1
fi
grep -E '^(src/|antt-project.json: 1 library)' library.log | sed 's/;.*//'

echo "== mutants, each of which has to be refused"
failed=0
for mutant in "$here"/mutants/*.antt; do
  name=$(basename "$mutant" .antt)
  expected=$(sed -n 's/^-- expect: //p' "$mutant")
  cp "$mutant" "src/Lemmas/$name.antt"
  echo "pub mod $name" >> src/Lemmas.antt
  status=0
  "$antt" check "src/Lemmas/$name.antt" > mutant.log 2>&1 || status=$?
  # The first error's kind, as in "src/Lemmas/X.antt:9:21: TacticRefused: ..."
  found=$(sed -nE "s|^src/Lemmas/$name\\.antt:[0-9:]+ ([A-Za-z]+):.*|\\1|p" mutant.log | grep -v '^warning$' | head -n 1 || true)
  # Status 1 is "refused". 0 would be a false theorem accepted, and 2 or 3 a broken mutant or a limit.
  if [ "$status" = 1 ] && [ -n "$expected" ] && [ "$found" = "$expected" ]; then
    echo "refused   $name: $found"
  else
    echo "NOT AS EXPECTED   $name: exit $status, ${found:-no error}, expected ${expected:-an '-- expect:' line}"
    sed 's/^/    /' mutant.log | cut -c1-300
    failed=1
  fi
done
if [ "$failed" != 0 ]; then
  echo "FAILED: a mutant was not refused as expected" >&2
  exit 1
fi
echo "ok"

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
# 2. Each file of mutants/ states something false. Its `-- expect: KIND: TEXT` line names the kind
#    of refusal that shows it, and words that the refusal has to contain, such as those that
#    introduce a counterexample. A mutant that is accepted, or that fails for another reason such
#    as a renamed import, fails this script.

set -euo pipefail
here=$(dirname "$(realpath "$0")")
source "$here/find-antt.sh"

# Under a relative TMPDIR, mktemp gives a relative folder. antt takes a cache folder only by a whole path,
# and the trap runs after the `cd` below, so the path is made whole.
work=$(realpath "$(mktemp -d)")
trap 'rm -rf "$work"' EXIT
# antt trusts its cache. This run's own starts empty, so every declaration is elaborated and checked here,
# AnTT's own library included, and nothing is read from or left in ~/.cache/antt.
export ANTT_CACHE_DIR=$work/cache
cd "$work"

# The crate's specs/ is the library's root, and its lemmas/ are the modules below `Lemmas`.
mkdir -p src/Lemmas
cp -r "$here/ciphers/specs/." src/
cp -r "$here/ciphers/lemmas/." src/Lemmas/
# A path goes into the project file as a JSON string, so its backslashes and quotes are escaped.
# Nothing here escapes a tab or a newline, so a path with one is refused before it makes a file that antt can't read.
case $lib in
  *[[:cntrl:]]*) echo "error: the path of Rattle's checkout has a control character, such as a tab or a newline: move the checkout" >&2; exit 2 ;;
esac
json() { local text=${1//\\/\\\\}; printf '%s' "${text//\"/\\\"}"; }
printf '{"name": "Rattle-ciphers-specs", "mounts": {"std": "%s", "native": "%s/native", "Rattle.ciphers.specs": "."}, "native-extensions": ["nat"]}\n' \
  "$(json "$lib")" "$(json "$lib")" > antt-project.json

echo "== specs and theorems"
if ! "$antt" check src > library.log 2>&1; then
  cat library.log >&2
  echo "FAILED: the library was not accepted" >&2
  exit 1
fi
# The verdict is in already: this only shows the counts.
grep -E '^(src/|antt-project.json: 1 library)' library.log || true

echo "== mutants, each of which has to be refused"
failed=0
for mutant in "$here"/mutants/*.antt; do
  name=$(basename "$mutant" .antt)
  expected=$(sed -n 's/^-- expect: //p' "$mutant")
  kind=${expected%%:*} text=${expected#*: }
  cp "$mutant" "src/Lemmas/$name.antt"
  echo "pub mod $name" >> src/Lemmas.antt
  status=0
  "$antt" check "src/Lemmas/$name.antt" > mutant.log 2>&1 || status=$?
  # The first error's kind, as in "src/Lemmas/X.antt:9:21: TacticRefused: ...". Warnings and notes are in lower case.
  found=$(sed -nE "s|^src/Lemmas/$name\\.antt:[0-9:]+ ([A-Z][A-Za-z]+):.*|\\1|p" mutant.log | head -n 1)
  # Status 1 is "refused". 0 would be a false theorem accepted, and 2 or 3 a broken mutant or a limit.
  if [ "$status" = 1 ] && [ -n "$expected" ] && [ "$found" = "$kind" ] && grep -qF -- "$text" mutant.log; then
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

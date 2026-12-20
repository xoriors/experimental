#!/bin/bash
# prove.sh: checks that the Rattle code meets its contracts, with the Rattle compiler's prover.
#
#   RATTLE_REPO=/path/to/rattle ./prove.sh            the ciphers crate and the demo's theorem
#   RATTLE_REPO=/path/to/rattle ./prove.sh --verdict  also the verdict on the whole demo program
#
# It needs the full compiler, which has no prebuilt binary: $RATTLE, or what Rattle's bootstrap
# leaves in the checkout, rattle/build/rattle at its end or rattle/build/stage2/rattle on the way.
#
# Bazel is how Rattle means this to be run (`bazel build //...` here, with MODULE.bazel). This script
# is for a machine where Bazel can't be used. It runs the compiler's proof steps in Bazel's order, with
# the arguments that rattle/bazel/proofs.bzl and logic.bzl give them. It follows Rattle at the commit
# that the README names, and a later Rattle may want other arguments.
#
#   logic      Rattle's own logic, which every proof below is checked against           (13 s)
#   contracts  what a crate promises: its interface, and its specs/ and lemmas/         (core: 2 min)
#   theorem    the crate's proofs/: every goal of every function has to be answered
#   typing     the theorem is type checked, and only then is the crate proved
#   verdict    the theorems of the program's crates are linked, `main`'s contract is checked of
#              the whole program, and the proved code is compiled to an executable
#
# Three things that Bazel does are not done here. The README, "How the proofs were checked", says more.
#   - No `bodies` step, whose output a verdict takes as hints for its optimizer.
#   - No second proof of a crate with its tests (NAME.tests). The script refuses a crate that has a
#     test in Rattle, and a file in proofs/ or lemmas/ that is not .antt, as Rattle's rules do.
#   - No sandbox. The compiler gets an empty environment, but no file is hidden from it.
#
# The times are for 4 cores: 3 minutes for a first run, and 20 seconds after that. What the logic's
# and core's steps write is kept in $PROOFS (by default beside the compiler, in rattle/build/proofs)
# and reused while the compiler, the logic and core are the same. This folder's steps are run again
# every time. $PROOFS has to be a folder of this script's own: when one of the three has changed, the
# script removes what it kept there.
#
# --verdict also needs the theorem of Rattle's core library, which is Rattle's proof and not ours:
# 7 minutes, and 8 GiB of memory. From nothing, the whole run with --verdict takes 10 minutes.
#
# It needs Bash 4.4 or later, flock, the GNU tools, and a checkout of Rattle that it can write to: the
# logic's call table and a lock go into rattle/build. A second run on the same checkout waits for the first.

set -euo pipefail
# A failure inside $(..) stops the script too, and names sort the same way everywhere. Bash 4.4 or later.
shopt -s inherit_errexit
export LC_ALL=C
here=$(dirname "$(realpath "$0")")
: "${RATTLE_REPO:?set RATTLE_REPO to a checkout of https://github.com/anthropics/rattle}"
repo=$(realpath -e "$RATTLE_REPO")/rattle
if [ ! -f "$repo/bootstrap/steps.sh" ] || [ ! -d "$repo/library/core" ]; then
  echo "error: RATTLE_REPO has to be the root of Rattle's checkout, which holds rattle/ and antt/: $RATTLE_REPO has no rattle/bootstrap" >&2
  exit 2
fi
rattle=${RATTLE:-}
for candidate in "$repo/build/rattle" "$repo/build/stage2/rattle"; do
  if [ -z "$rattle" ] && [ -x "$candidate" ]; then rattle=$candidate; fi
done
if [ -z "$rattle" ] || [ ! -x "$rattle" ]; then
  echo "error: no Rattle compiler${rattle:+ at $rattle}. Build one with ./bootstrap.sh in $repo, or set RATTLE." >&2
  exit 2
fi
rattle=$(realpath -e "$rattle")
verdict=no
case $#:${1:-} in
  0:) ;;
  1:--verdict) verdict=yes ;;
  *) echo "usage: RATTLE_REPO=/path/to/rattle $0 [--verdict]" >&2; exit 2 ;;
esac

out=$(realpath -m "${PROOFS:-$repo/build/proofs}")
threads=${THREADS:-$(nproc)}
# Lists of files are read a line at a time.
case $here$out$repo in
  *[[:cntrl:]]*) echo "error: a path here has a control character, such as a tab or a newline" >&2; exit 2 ;;
esac
cd "$repo"

# Every run writes the logic's call table into the checkout's build/ and reads it until the end, so
# two runs on one checkout would spoil each other, even with a PROOFS each. The second one waits.
# A checkout whose compiler was built elsewhere has no build/ yet.
mkdir -p build
exec 9> build/prove.lock
if ! flock -n 9; then
  echo "waiting for another run of this script on $repo"
  flock 9
fi

# What the script keeps is removed when the compiler changes, so it has to be in a folder of the script's own.
# `key` marks the folder as that. It is there from the start, empty, so that a run that was stopped early
# leaves a folder that the next run takes.
if [ -d "$out" ] && [ ! -f "$out/key" ] && [ -n "$(ls -A "$out")" ]; then
  echo "error: $out is not empty and was not made by this script. Set PROOFS to a new folder." >&2
  exit 2
fi
mkdir -p "$out"
[ -f "$out/key" ] || : > "$out/key"

step() { echo "== $*"; }

# compiler WORD..: the compiler, with nothing in its environment but the allocator settings of
# rattle/bazel/malloc.bzl, as under Bazel. So no variable of the caller's, such as antt's cache folder, reaches it.
compiler() {
  env -i GLIBC_TUNABLES=glibc.malloc.top_pad=67108864:glibc.malloc.hugetlb=1:glibc.malloc.tcache_count=1000 "$rattle" "$@"
}

# lines NAME COMMAND..: fills the array NAME with the lines that the command prints, and fails if the command does.
# `mapfile < <(..)` would go on with a part of the list.
lines() {
  local -n into=$1
  local text
  shift
  text=$("$@")
  into=()
  [ -z "$text" ] || mapfile -t into <<< "$text"
}

# ---- The logic

# logic_of NAME: writes NAME.hashes and NAME.args, the libraries of //bazel:NAME with their hashes and folders.
# `hash_logic` of Rattle's bootstrap lists those of //bazel:stated_logic, and the others are added as BUILD.bazel does.
logic_of() {
  local name=$1 extra pair folder library files
  extra=("antt/lib/native-text text" "logic/checker RattleChecker" "logic/linux/descriptors RattleLinuxDescriptors" "logic/reordering RattleReordering")
  [ "$name" != linux-logic ] || extra+=("logic/linux/host RattleLinuxHost")
  {
    (source bootstrap/steps.sh && hash_logic)
    for pair in "${extra[@]}"; do
      read -r folder library <<< "$pair"
      files=$(find -L "$folder/src" -name '*.antt' -printf '%P\n' | sort)
      bash bazel/hash_library.sh "$library" "$folder/src" $files
    done
  } > "$out/$name.hashes"
  {
    sed -En '/name = "(compiler|stated)_logic"/,/^\)/ s|.*"//(.*)": "(.*)",|\1 \2|p' bazel/BUILD.bazel | grep . |
      sed 's|^antt:std|antt/lib|; s|^antt:native|antt/lib/native|; s|^antt:reals|antt/lib/reals|; s|^antt:|antt/port/|' |
      sed 's|^logic/linux/table|build/call-table|'
    printf '%s\n' "${extra[@]}"
  } | while read -r folder library; do echo --logic; echo "$library=$folder/src"; done > "$out/$name.args"
}

# check_logic NAME [BASE]: checks the logic into the folder checked-NAME, starting from a copy of BASE's.
check_logic() {
  local name=$1 base=${2:-} words
  rm -rf "$out/checked-$name"
  if [ -n "$base" ]; then
    cp -RL "$out/checked-$base/." "$out/checked-$name"
    chmod -R u+w "$out/checked-$name"
  fi
  mapfile -t words < "$out/$name.args"
  compiler logic --crate-name "checked_${name//-/_}" --output "$out/checked-$name" --threads "$threads" \
    --logic-hashes "$out/$name.hashes" "${words[@]}"
}

# once MARK TITLE COMMAND..: runs the command unless it passed before, for the same compiler, logic and core.
# The mark is written only after the command, so a step that failed or was stopped is run again.
once() {
  local mark=$out/$1.checked
  step "$2"
  shift 2
  if [ -f "$mark" ]; then
    echo "as checked before"
  else
    "$@"
    touch "$mark"
    echo "checked"
  fi
}

# ---- A crate's steps

# antt_files OPTION FOLDER specs|proofs: the words that hand a step the crate's .antt files, each as NAME=PATH.
# lemmas/ stands for specs/Lemmas/, and the contracts also read proofs/Impls, as `antt_name` of proofs.bzl has it.
# Files only: an editor's lock, such as Emacs's `.#NAME.antt`, is a link to nothing.
antt_files() {
  local option=$1 folder=$2 kind=$3 file
  if [ "$kind" = specs ]; then
    [ ! -d "$folder/specs" ] || find -L "$folder/specs" -name '*.antt' -type f | sort |
      while read -r file; do echo "$option"; echo "${file#"$folder/specs/"}=$file"; done
    [ ! -d "$folder/lemmas" ] || find -L "$folder/lemmas" -name '*.antt' -type f | sort |
      while read -r file; do echo "$option"; echo "Lemmas/${file#"$folder/lemmas/"}=$file"; done
    { [ ! -f "$folder/proofs/Impls.antt" ] || echo "$folder/proofs/Impls.antt"
      [ ! -d "$folder/proofs/Impls" ] || find -L "$folder/proofs/Impls" -name '*.antt' -type f | sort; } |
      while read -r file; do echo "$option"; echo "../${file#"$folder/"}=$file"; done
  else
    [ ! -d "$folder/proofs" ] || find -L "$folder/proofs" -name '*.antt' -type f | sort |
      while read -r file; do echo "$option"; echo "${file#"$folder/proofs/"}=$file"; done
  fi
}

# as_bazel_takes FOLDER: refuses what Rattle's Bazel rules refuse, or would treat in another way than this script.
as_bazel_takes() {
  local folder=$1 other
  # `_check_proofs_folder` of rules.bzl: a review may skip these folders, so they hold nothing that a build would run.
  other=$(find "$folder" \( -path "$folder/proofs/*" -o -path "$folder/lemmas/*" \) ! -type d ! -name '*.antt' -print -quit)
  if [ -n "$other" ]; then
    echo "error: proofs/ and lemmas/ may have only .antt files, but there is $other" >&2
    exit 1
  fi
  # Bazel proves a crate a second time with its tests, as NAME.tests. This script has no such step.
  if grep -rnE --include='*.rt' '^[[:space:]]*#\[(test|cfg\(test\))' "$folder/src"; then
    echo "error: $folder has tests in Rattle, which this script does not prove. Build it with Bazel." >&2
    exit 1
  fi
}

root_of() { if [ -f "$1/src/lib.rt" ]; then echo "$1/src/lib.rt"; else echo "$1/src/main.rt"; fi; }

# run STEP NAME OUTPUT WORD..: one step of the compiler, against the logic in `logic`.
# antt trusts the cache beside a step's output, so the cache is emptied first, as Bazel does.
run() {
  local step=$1 name=$2 output=$3 words library=()
  shift 3
  # Only core is the standard library's here. Its contracts are read by every crate's own.
  if [ "$name" = core ] || [ "$step" = contracts ]; then library=(--library-crates core); fi
  mapfile -t words < "$out/$logic.args"
  rm -rf "$output.cache"
  compiler "$step" --crate-name "$name" "${library[@]}" --output "$output" --threads "$threads" \
    --logic-hashes "$out/$logic.hashes" "${words[@]}" --checked-logic "$out/checked-$logic" "$@"
}

# interface NAME FOLDER DEP..: what other crates are checked and compiled against.
interface() {
  local name=$1 folder=$2 dep deps=() library=()
  shift 2
  # This step writes the codegen interface too, and for that it takes those of the crates below.
  for dep; do deps+=(--interface "$out/$dep.rti" --codegen-interface "$out/$dep.rtc"); done
  [ "$name" != core ] || library=(--library-crates core)
  compiler interface --crate-name "$name" "${library[@]}" --threads "$threads" --output "$out/$name.rti" \
    --codegen-output "$out/$name.rtc" "${deps[@]}" "$(root_of "$folder")"
}

# below DEP..: the interfaces and contracts of a crate's direct dependencies and of core, for a proof step. Under
# Bazel such a step also takes their codegen interfaces if the target says `const_eval = True`. Neither target here does.
below() {
  local dep
  for dep; do echo --interface; echo "$out/$dep.rti"; echo --contracts; echo "$out/$dep.contracts"; done
}

# contracts NAME FOLDER DEP.. [-- OPTION..]
contracts() {
  local name=$1 folder=$2 deps=() specs
  shift 2
  while [ $# -gt 0 ] && [ "$1" != -- ]; do deps+=("$1"); shift; done
  [ $# -eq 0 ] || shift
  lines deps below "${deps[@]}"
  lines specs antt_files --antt "$folder" specs
  run contracts "$name" "$out/$name.contracts" "$@" "${deps[@]}" "${specs[@]}" --untracked "$(root_of "$folder")"
}

# theorem library|program NAME FOLDER DEP.. [-- OPTION..]
# A library's theorem is checked against its own contracts, which other crates rely on. A program has
# no contracts step, so its theorem reads its specs itself.
theorem() {
  local kind=$1 name=$2 folder=$3 deps=() own proofs
  shift 3
  while [ $# -gt 0 ] && [ "$1" != -- ]; do deps+=("$1"); shift; done
  [ $# -eq 0 ] || shift
  lines deps below "${deps[@]}"
  lines proofs antt_files --antt "$folder" proofs
  if [ "$kind" = library ]; then own=(--contracts "$out/$name.contracts"); else lines own antt_files --spec "$folder" specs; fi
  run theorem "$name" "$out/$name.theorem" "$@" "${deps[@]}" "${own[@]}" "${proofs[@]}" --untracked "$(root_of "$folder")"
}

# typing NAME BELOW..: type checks a crate's theorem, given the contracts of every crate below it. A library isn't
# proved without this. A verdict does the same for the program's own theorem, so Bazel leaves that to the verdict.
typing() {
  local name=$1 dep deps=()
  shift
  for dep; do deps+=(--contracts "$out/$dep.contracts"); done
  run typing "$name" "$out/$name.typing" "${deps[@]}" "$out/$name.theorem"
}

# ---- The build

# core is Rattle's standard library. Its options are those of rattle/library/core/BUILD.bazel.
core=$repo/library/core

# What is kept from an earlier run holds for one compiler, one logic and one text of core. The compiler
# trusts the files that it finds, so when any of the three has changed, everything kept is removed.
logic_of logic
logic_of linux-logic
key=$({ sha256sum < "$rattle"; cat "$out/linux-logic.hashes"
  find -L "$core" -type f \( -name '*.rt' -o -name '*.antt' \) -print0 | sort -z | xargs -0 sha256sum; } | sha256sum)
if [ "$(cat "$out/key" 2> /dev/null)" != "$key" ]; then
  rm -rf "$out"/*.checked "$out"/checked-* "$out"/core.*
  echo "$key" > "$out/key"
fi

core_contracts() {
  interface core "$core"
  contracts core "$core" -- --max-type-depth 2
}

# A verdict takes of core only what the program reaches, which is what --sliced is for.
core_theorem() {
  local module unproved=() proofs
  for module in any-outline-unproved mem-unproved object-unproved slice-disjoint-unproved; do unproved+=(--unproved-module "$module"); done
  lines proofs antt_files --antt "$core" proofs
  run theorem core "$out/core.theorem" --max-type-depth 2 --contracts "$out/core.contracts" "${unproved[@]}" \
    "${proofs[@]}" --sliced --untracked "$(root_of "$core")"
}

core_typing() { run typing core "$out/core.typing" "$out/core.theorem" --sliced; }

logic=logic
once logic "Rattle's logic" check_logic logic
once core.contracts "core: its interface and contracts" core_contracts

as_bazel_takes "$here/ciphers"
as_bazel_takes "$here/demo"

step "ciphers: its interface and contracts (specs/ and lemmas/)"
interface ciphers "$here/ciphers" core
contracts ciphers "$here/ciphers" core
step "ciphers: its theorem (proofs/), and the theorem's types"
theorem library ciphers "$here/ciphers" core
typing ciphers core
echo "proved: every function of the ciphers crate meets its contract"

step "demo: its theorem, and the theorem's types"
theorem program demo "$here/demo" core ciphers
typing demo core ciphers
echo "proved: the demo's functions meet their contracts, \`main\`'s among them, given the contracts of the crates below"

if [ "$verdict" = no ]; then
  echo "ok. The verdict on the whole program, which also takes core's own theorem, is not part of this run: --verdict."
  exit 0
fi

once core.theorem "core: its theorem, which is Rattle's proof of its library (the long step)" core_theorem
once core.typing "core: its theorem's types" core_typing

# A verdict is checked against the logic with the proofs about Linux.
once linux-logic "the logic of the platform" check_logic linux-logic logic
logic=linux-logic

step "demo: the verdict"
run verdict demo "$out/demo.verdict" "$out/core.theorem" "$out/ciphers.typing" "$out/demo.theorem"
chmod +x "$out/demo.verdict"
echo "proved and compiled: $out/demo.verdict"
status=0
"$out/demo.verdict" || status=$?
echo "it ran, and its exit status is $status"
[ "$status" = 0 ]
echo "ok"

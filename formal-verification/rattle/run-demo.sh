#!/bin/bash
# run-demo.sh: compiles the crates with no Rattle compiler, and runs the demo.
#
#   RATTLE_REPO=/path/to/rattle ./run-demo.sh
#
# Rattle bootstraps itself from AnTT: `reference/stage0/stage0.sh` there takes Rattle source to an
# x86-64 Linux executable with nothing but the proof checker. This script points it at `core`,
# `ciphers` and `demo`. It takes about 25 minutes on 4 cores, nearly all of it for `core`. An
# interrupted run goes on from where it stopped, and a finished one is only run again.
#
# The build is kept in build/ beside this script, or in the folder that WORK names. There the
# script deletes only what an earlier run of it left: it refuses a folder that has a `work` or a
# `demo` of another origin.
#
# What this build does and doesn't show:
#   - It PROVES NOTHING about the contracts. The front end checks no `requires` or `ensures`,
#     no borrows and no overflow.
#   - The demo's exit status is 0 if every known answer came out right, and otherwise the number
#     of the first check that failed.
#
# It needs x86-64 Linux, Bash, the GNU tools, and the `antt` binary that check.sh uses.

set -euo pipefail
here=$(dirname "$(realpath "$0")")
source "$here/find-antt.sh"

# These are checked before anything is deleted or built, so that a wrong RATTLE_REPO doesn't cost the last build.
stage0=$RATTLE_REPO/rattle/reference/stage0/stage0.sh
core=$RATTLE_REPO/rattle/library/core/src/lib.rt
if [ ! -x "$stage0" ] || [ ! -f "$core" ]; then
  echo "error: RATTLE_REPO has to be the root of Rattle's checkout, which holds rattle/ and antt/: $RATTLE_REPO has no rattle/reference/stage0/stage0.sh, or no rattle/library/core/src/lib.rt" >&2
  exit 2
fi
# stage0.sh reads each line of its list of crates as words, so a path there can't have a space.
case "$here$RATTLE_REPO" in
  *[[:space:]]*)
    echo "error: stage0.sh can't take a path with a space in it. Move this folder ($here) or Rattle's ($RATTLE_REPO)" >&2
    exit 2
    ;;
esac

work=${WORK:-$here/build}
mkdir -p "$work"
work=$(realpath "$work")

# The pipeline keeps each step's result by name, so results of other sources, of another Rattle or
# of another antt have to go. Everything that the build reads is hashed, with its path: these crates,
# Rattle's sources and AnTT's library, and antt itself. Rattle's build/ only holds what is made from them.
# -xtype f also takes a link to a file, which sha256sum reads through: many modules of AnTT's library are
# links into antt/third_party. The files are put in the C locale's order, so the hash is the same under any locale.
sources=$(find "$here/ciphers/src" "$here/demo/src" "$RATTLE_REPO/rattle" "$RATTLE_REPO/antt/lib" "$antt" \
  -path "$RATTLE_REPO/rattle/build" -prune -o -xtype f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum)
if [ "$(cat "$work/sources.sha256" 2> /dev/null)" != "$sources" ]; then
  # WORK may name a folder that holds something else, so only one that this script filled is emptied.
  if [ ! -f "$work/sources.sha256" ] && { [ -e "$work/work" ] || [ -e "$work/demo" ]; }; then
    echo "error: $work has a work or a demo that this script did not make, and would delete. Remove them, or give WORK another folder" >&2
    exit 2
  fi
  rm -rf "$work/work" "$work/demo"
  echo "$sources" > "$work/sources.sha256"
fi

if [ ! -x "$work/demo" ]; then
  printf '%s\n' \
    "core $core" \
    "ciphers $here/ciphers/src/lib.rt" \
    "demo $here/demo/src/main.rt ciphers" > "$work/crates"

  # Each job may take 4 GiB, so the memory that is free limits how many run at once. This is Rattle's own rule.
  fit=$(awk '/^MemAvailable/ { print ($2 < 4.3e6 ? 1 : int($2 / 4.3e6)) }' /proc/meminfo)
  cores=$(nproc)
  # antt trusts its cache, so this build gets one of its own.
  if ! ANTT=$antt ANTT_CACHE_DIR=$work/antt-cache JOBS=${JOBS:-$((fit < cores ? fit : cores))} WORK=$work/work \
    "$stage0" --unproved "$work/crates" "$work/demo" 2> "$work/build.log"; then
    tail -n 40 "$work/build.log" >&2
    echo "FAILED: the build's log is $work/build.log" >&2
    exit 1
  fi
fi

# stage0.sh only reports an item that the reference front end refuses, such as a function with a type error,
# and it fails just if the program needs that item. So an item of these crates that it passed over fails here.
refused=$(grep -E '^skipped [0-9]+ (ciphers|demo)::' "$work/work/skipped" || [ $? = 1 ])
if [ -n "$refused" ]; then
  echo "$refused" >&2
  echo "FAILED: the front end refused the items above, so they were not compiled" >&2
  exit 1
fi

status=0
"$work/demo" || status=$?
if [ "$status" = 0 ]; then
  echo "ok: the demo exited with status 0, so every known answer came out right"
elif [ "$status" -lt 128 ]; then
  echo "FAILED: the demo exited with status $status, the number of the first check that failed"
else
  echo "FAILED: the demo was killed by signal $((status - 128)): it crashed"
fi
exit "$status"

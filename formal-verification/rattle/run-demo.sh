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
# What this build does and doesn't show:
#   - It PROVES NOTHING about the contracts. The front end checks no `requires` or `ensures`,
#     no borrows and no overflow.
#   - The demo's exit status is 0 if every known answer came out right, and otherwise the number
#     of the first check that failed.
#
# It needs x86-64 Linux, Bash, the GNU tools, and the `antt` binary that check.sh uses.

set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
source "$here/find-antt.sh"
work=${WORK:-$here/build}
mkdir -p "$work"
work=$(cd "$work" && pwd)

# The pipeline keeps each step's result by name, so results of other sources, of another Rattle or
# of another antt have to go.
sources=$( {
  cd "$here"
  find ciphers/src demo/src -name '*.rt' | sort | xargs sha256sum
  sha256sum run-demo.sh "$antt"
  echo "$RATTLE_REPO"
  git -C "$RATTLE_REPO" rev-parse HEAD 2> /dev/null || true
  git -C "$RATTLE_REPO" status --porcelain --untracked-files=no 2> /dev/null || true
} | sha256sum)
if [ "$(cat "$work/sources.sha256" 2> /dev/null)" != "$sources" ]; then
  rm -rf "$work/work" "$work/demo"
  echo "$sources" > "$work/sources.sha256"
fi

if [ ! -x "$work/demo" ]; then
  printf '%s\n' \
    "core $RATTLE_REPO/rattle/library/core/src/lib.rt" \
    "ciphers $here/ciphers/src/lib.rt" \
    "demo $here/demo/src/main.rt ciphers" > "$work/crates"

  # Each job may take 4 GiB, so the memory that is free limits how many run at once. This is Rattle's own rule.
  fit=$(awk '/^MemAvailable/ { print ($2 < 4.3e6 ? 1 : int($2 / 4.3e6)) }' /proc/meminfo)
  cores=$(nproc)
  # antt trusts its cache, so this build gets one of its own.
  if ! ANTT=$antt ANTT_CACHE_DIR=$work/antt-cache JOBS=${JOBS:-$((fit < cores ? fit : cores))} WORK=$work/work \
    "$RATTLE_REPO/rattle/reference/stage0/stage0.sh" --unproved "$work/crates" "$work/demo" 2> "$work/build.log"; then
    tail -n 40 "$work/build.log" >&2
    echo "FAILED: the build's log is $work/build.log" >&2
    exit 1
  fi
fi

status=0
"$work/demo" || status=$?
if [ "$status" = 0 ]; then
  echo "ok: the demo exited with status 0, so every known answer came out right"
elif [ "$status" -le 32 ]; then
  echo "FAILED: the demo exited with status $status, the number of the first check that failed"
else
  echo "FAILED: the demo exited with status $status, which is no check's number: it crashed"
fi
exit "$status"

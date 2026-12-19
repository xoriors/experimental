#!/bin/bash
# run-demo.sh: compiles the crates with no Rattle compiler, and runs the demo.
#
#   RATTLE_REPO=/path/to/rattle ./run-demo.sh
#
# Rattle bootstraps itself from AnTT: `reference/stage0/stage0.sh` there takes Rattle source to an
# x86-64 Linux executable with nothing but the proof checker. This script points it at `core`,
# `ciphers` and `demo`. It takes about 25 minutes on 4 cores, nearly all of it for `core`, and a
# second run goes on from where the first one stopped.
#
# What this build does and doesn't show:
#   - It PROVES NOTHING about the contracts. The front end checks no `requires` or `ensures`.
#   - The machine code is proved to act as the front end's MIR does. That is the bootstrap
#     backend's theorem, and AnTT checks it for this program while assembling.
#   - The demo's exit status is 0 if every known answer came out right, and otherwise the number
#     of the first check that failed.
#
# It needs x86-64 Linux, rustup (only if `antt` isn't built yet), Bash and the GNU tools.

set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
: "${RATTLE_REPO:?set RATTLE_REPO to a checkout of https://github.com/anthropics/rattle}"
work=${WORK:-$here/build}
mkdir -p "$work"
work=$(cd "$work" && pwd)

cd "$RATTLE_REPO/rattle"
source bootstrap/steps.sh
# Stage 0 of Rattle's bootstrap: the proof checker, and the three crates that are computed from other sources.
if [ ! -x build/cargo/release/antt ]; then
  (cd ../antt && rustup target add x86_64-unknown-linux-musl)
  build_antt
fi
[ -e build/compiler/cli/source-hash/src/lib.rt ] || generate_sources

printf '%s\n' \
  "core $PWD/library/core/src/lib.rt" \
  "ciphers $here/ciphers/src/lib.rt" \
  "demo $here/demo/src/main.rt ciphers" > "$work/crates"

# antt trusts its cache, so this build gets one of its own.
export ANTT_CACHE_DIR=$work/antt-cache
JOBS=${JOBS:-$(nproc)} WORK=$work/work reference/stage0/stage0.sh --unproved "$work/crates" "$work/demo" 2> "$work/build.log" ||
  { tail -n 40 "$work/build.log" >&2; echo "FAILED: the build log is $work/build.log" >&2; exit 1; }

status=0
"$work/demo" || status=$?
echo "demo exited with status $status"
[ "$status" = 0 ] && echo "ok: every known answer came out right" || echo "FAILED: check $status"
exit "$status"

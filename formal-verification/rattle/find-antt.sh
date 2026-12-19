# Sourced by check.sh and run-demo.sh: sets `antt` to the proof checker, and `lib` to its library.
#
# It takes $ANTT, or `antt` on the PATH, or the binary that either of Rattle's two builds leaves:
# `cargo build --release -p antt` in its antt/ folder, or its own bootstrap.

: "${RATTLE_REPO:?set RATTLE_REPO to a checkout of https://github.com/anthropics/rattle}"
RATTLE_REPO=$(cd "$RATTLE_REPO" && pwd)
lib=$RATTLE_REPO/antt/lib

antt=${ANTT:-$(command -v antt || true)}
for candidate in "$RATTLE_REPO/antt/target/release/antt" "$RATTLE_REPO/rattle/build/cargo/release/antt"; do
  if [ -z "$antt" ] && [ -x "$candidate" ]; then antt=$candidate; fi
done
if [ -z "$antt" ]; then
  echo "error: no antt. Build it with: (cd $RATTLE_REPO/antt && cargo build --release -p antt)" >&2
  exit 2
fi

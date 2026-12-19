# Sourced by check.sh and run-demo.sh: sets `antt` to the proof checker, and `lib` to its library.
#
# It takes $ANTT, or `antt` on the PATH, or the binary that either of Rattle's two builds leaves:
# `cargo build --release -p antt` in its antt/ folder, or its own bootstrap.

: "${RATTLE_REPO:?set RATTLE_REPO to a checkout of https://github.com/anthropics/rattle}"
RATTLE_REPO=$(realpath -e "$RATTLE_REPO")
lib=$RATTLE_REPO/antt/lib
if [ ! -d "$lib" ]; then
  echo "error: RATTLE_REPO has to be the root of Rattle's checkout, which holds rattle/ and antt/: $RATTLE_REPO has no antt/lib" >&2
  exit 2
fi

antt=${ANTT:-$(command -v antt || true)}
for candidate in "$RATTLE_REPO/antt/target/release/antt" "$RATTLE_REPO/rattle/build/cargo/release/antt"; do
  if [ -z "$antt" ] && [ -x "$candidate" ]; then antt=$candidate; fi
done
if [ -z "$antt" ]; then
  echo "error: no antt. Build it with: (cd $RATTLE_REPO/antt && cargo build --release -p antt)" >&2
  exit 2
fi
# The scripts change folder before they call it, so a name or a relative path becomes a whole one.
if ! antt=$(realpath -e "$(command -v "$antt")" 2> /dev/null) || [ ! -x "$antt" ]; then
  echo "error: ANTT is not a program that can be run: ${ANTT:-}" >&2
  exit 2
fi

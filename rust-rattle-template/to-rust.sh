#!/bin/bash
# to-rust.sh [--check]: writes the Rust copy of the Rattle core.
#
#   core/src/NAME.rt  ->  core/rust/src/NAME.rs
#
# Run it after any change to a .rt file. core/rust/build.rs fails the Rust build until the copies carry
# the hashes of the .rt files as they are. With --check it writes nothing, and fails if a copy is
# missing, stale or edited by hand.
set -euo pipefail
here=$(dirname "$(realpath "$0")")
exec python3 "$here/tools/rt2rs.py" "$@" "$here/core/src" "$here/core/rust/src"

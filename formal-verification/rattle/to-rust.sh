#!/bin/bash
# to-rust.sh [--check]: writes the Rust copies of the Rattle sources into rust/.
#
#   ciphers/src/NAME.rt  ->  rust/src/NAME.rs           the crate
#   demo/src/main.rt     ->  rust/tests/demo/main.rs    its known-answer checks, as the test `demo`
#
# Run it after any change to a .rt file. rust/build.rs fails the Rust build until the copies carry
# the hashes of the .rt files as they are. With --check it writes nothing, and fails if a copy is
# missing, stale or edited by hand. The converter and its rules are in the skill `rattle-to-rust`.

set -euo pipefail
here=$(dirname "$(realpath "$0")")
exec python3 "$here/../../.claude/skills/rattle-to-rust/rt2rs.py" "$@" \
  "$here/ciphers/src" "$here/rust/src" "$here/demo/src" "$here/rust/tests/demo"

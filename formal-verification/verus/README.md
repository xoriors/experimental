# Verus experiment

[Verus](https://github.com/verus-lang/verus) verifies Rust code against specs written in Rust syntax, using the Z3 SMT solver. Proofs run at compile time and are checked for **all** inputs, with no test cases. Specs and proofs are erased from the compiled binary, so there is no runtime cost.

This folder is a small first try at it, next to the other approaches in `formal-verification/` (Lean, Bend, TLA+, each on its own PR).

## What is verified

| File | Property proved |
|---|---|
| `src/binary_search.rs` | On a sorted `Vec<u64>`, `Some(i)` implies `v[i] == k` and `None` implies `k` is absent. No arithmetic overflow, and the loop terminates (`decreases hi - lo`). |
| `src/ring_buffer.rs` | A fixed-capacity FIFO. `push`/`pop` change the abstract `Seq<u64>` view exactly as a queue should (`push` appends, `pop` returns the head and drops it, a full or empty buffer is left unchanged). The invariant `wf` is preserved, and the index arithmetic across wrap-around never overflows. |

Result: `9 verified, 0 errors` (Verus built from `main` (2026-11-29), Z3 4.16.0, Rust 1.100.0).

`buggy/` has two broken variants that Verus **rejects**, to show the checker bites:

- `overflow_midpoint.rs`: `(lo + hi) / 2` gives `possible arithmetic underflow/overflow`.
- `off_by_one_search.rs`: `lo = mid` gives `decreases not satisfied` and `invariant not satisfied`.

## Run it

```sh
# 1. Get Verus: a release binary (INSTALL.md in the Verus repo) or build from source:
git clone --depth 1 https://github.com/verus-lang/verus && cd verus/source
#    Z3 (exact version in tools/get-z3.sh) must be on VERUS_Z3_PATH
export VERUS_Z3_PATH=/path/to/z3
cargo install cargo-make --locked && cargo make build     # about 8 minutes, installs rustc 1.100.0 via rust-toolchain.toml
cd -                                                      # back to the root of this repository
# 2. Verify and run (from the root of this repository):
VERUS=/path/to/verus/source/target-verus/release/verus ./formal-verification/verus/run.sh
```

## Notes from doing it

- **Binary search was easy.** The loop invariants (`v[i] < k` below `lo`, `v[i] > k` from `hi`) are what you would write on paper, and Z3 did the rest. The one trap Verus caught for free is the textbook midpoint overflow.
- **The ring buffer took real proof work.** Verus cannot reason about `(head + i) % cap` unprompted. It needed a small `lemma_wrap` (for `x < 2*cap`, `x % cap` is `x` or `x - cap`) and `lemma_add_mod_noop`, plus `assert forall` blocks saying that the pushed slot collides with no live element. Choose the data layout with the proof in mind.
- **Triggers are a learning curve.** `assert forall` over `%` expressions needed manual `#[trigger]` annotations, and `=~=` (extensional equality) is how you prove two `Seq`s equal.
- **Mutable references have a new syntax.** In `ensures`, `&mut self` must be written `old(self)` / `final(self)`, an easy break if you copy older Verus examples.
- **Install is heavy.** No prebuilt binary for this platform, so a from-source build (about 8 minutes) and an exact Z3 and Rust version were needed. `rustup` and a Z3 download must be reachable.
- **Opaque types.** A `pub open spec fn` cannot read private fields, so `wf` and `view` are `closed`. Callers see only the `ensures` clauses, which is the point.

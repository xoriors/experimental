# Rust workspace with a proved core in Rattle

A starter for a Rust project where most code is ordinary hand-written Rust, and a small critical core is
written and proved in [Rattle](https://github.com/anthropics/rattle), then converted to Rust and used as a
normal dependency. Rattle is a research preview: unaudited, unmaintained, not for production.

```
Cargo.toml          workspace: core/rust and everything under crates/
to-rust.sh          converts core/src/*.rt into core/rust/src/*.rs  (--check: verify only)
check.sh            checks core/specs and core/lemmas with AnTT, and that core/mutants are refused
core/               the critical core, a Rattle crate named `vital`
  src/*.rt          the code and its contracts: the only files you edit here
  specs/ lemmas/    what the contracts mean, and the theorems about them (AnTT)
  proofs/           the loop invariants and goal answers that prove the code meets its contracts
  mutants/          false theorems that check.sh requires to be refused
  rust/             the Rust crate `vital`: GENERATED src/, a build.rs, your own tests/
crates/app/         hand-written Rust that depends on `vital`; add more crates beside it
tools/rt2rs.py      the converter (and its tests)
```

The example core is `vital::compare::ct_eq`, a tag comparison that looks at every byte, with the theorem
that it answers exactly "are the two slices equal?". Replace it with your own functions.

## Use it

```
cargo generate --path rust-rattle-template --name my-project   # or just copy the folder
cd my-project && cargo test
```

The template has no `{{placeholders}}`, so a plain copy works as well. Rename `app` and `vital` freely, but
rename a Rattle crate in all of these: the folder-level `BUILD.bazel` target, `Rattle.vital` in
`core/specs`, `core/lemmas`, `core/proofs`, `core/mutants` and `check.sh`, and the `name` in `core/rust/Cargo.toml`.

## The loop

1. **Edit** a `.rt` file in `core/src/` (or its spec in `core/specs/`).
2. **Prove.** `RATTLE_REPO=/path/to/rattle ./check.sh` checks specs, lemmas and mutants with the `antt`
   binary. Contracts on the code itself are proved by the Rattle compiler (`bazel build //core:vital`
   with `.bazelrc` pointing at your Rattle checkout). A working example of driving that, with loop
   invariants and goal answers, is `formal-verification/rattle/prove.sh` in the repository this came from.
3. **Convert.** `./to-rust.sh` rewrites `core/rust/src/`. Each copy starts with the SHA-256 of its `.rt`
   file and of its own text.
4. **Test.** `cargo test`. `core/rust/build.rs` fails the build if a `.rt` file changed since its copy was
   made, if a copy was edited by hand, or if a copy's `.rt` file is gone. `./to-rust.sh --check` does the
   same without building.

Commit the `.rt` file and its `.rs` copy together. Never edit a generated file. A line `// rust: TEXT` in a
`.rt` file becomes `TEXT` in the copy, for Rust-only things such as `#![no_std]`; each one is Rust that no
proof covers.

## Limits

- **The proof stops at the core's edge.** Contracts say what the core does for callers that meet its
  `requires`. Rust code calling it is not proved to meet them: `requires` is the caller's duty.
- **The core can't use external crates.** Rattle has no registry; the core sees `core` and its own modules.
  Put anything needing `std`, allocation or crates in the hand-written crates.
- **rustc's output is not proved.** The theorems are about the Rattle code. The Rust copy is the same text
  with the contracts moved into doc comments; rustc compiling it correctly, and the hash check, are trust
  in the toolchain and the converter, not proof. The check also only catches staleness, not a wrong proof.
- **Timing is not proved.** `ct_eq` is written to look at every byte, but no contract states constant time.
- **Rattle's `#![total]` is not in the Rust copy**: rustc checks none of the contracts.
- Cargo reruns `build.rs` only when file modification times change; a clean build or `--check` always compares.
- **How it was checked (21 Dec 2026):** with Rattle at commit 3237c14, bootstrapped on x86-64 Linux,
  `check.sh` passes, and the compiler proves every function of `vital` against its contract with the
  answers in `core/proofs/`. The compiler's proof steps were driven by a script modelled on
  `formal-verification/rattle/prove.sh`, not by Bazel: the Bazel target has not been run.

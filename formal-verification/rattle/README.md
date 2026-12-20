# rattle: a cipher and its building blocks, with proofs

A small crate of symmetric-encryption primitives written in [Rattle](https://github.com/anthropics/rattle),
Anthropic's Rust-like language whose functions carry contracts and whose contracts are proved. It is here to
show what the language looks like and what it lets you say about code:

- **XTEA**, a real 64-bit block cipher, with the theorem that decryption undoes encryption for every key and
  every block, and its published test vectors as theorems.
- **Stream ciphers** (one-time pad, repeating key, XTEA in counter mode), all three covered by one theorem.
- **32-bit rotations**, the "R" of add-rotate-xor ciphers, with the theorem that they lose no bit.
- **A tag comparison** that looks at every byte, with the theorem that it answers exactly "are these equal?".

Each theorem is about a specification, and each function's contract says that it computes that
specification. Both halves are machine-checked: the theorems by AnTT, and the contracts by the Rattle
compiler's prover. The status table below says which tool checked what, and what no tool checked.

The same code also builds as an ordinary Rust crate, in [`rust/`](rust/). Its files are generated from the
Rattle files, and its build fails when a Rattle file has changed since. [The Rust side](#the-rust-side) shows
how a Rust project can keep its core in Rattle this way.

Rattle is a research preview: unaudited, unmaintained, and not for production. So is everything here.

## What is checked, and by what

Read this table before anything else. The two halves of a Rattle proof are checked by different tools, and
only one of them is quick to set up: the other needs a compiler that takes hours to build.

| Layer | Status | Checked by |
| --- | --- | --- |
| The specifications in `ciphers/specs/`, and the 44 theorems about them in `ciphers/lemmas/` | **Machine-checked.** 75 declarations accepted, no hole, no axiom. | `./check.sh`, which needs only the AnTT proof checker (a 20-minute Cargo build) and runs in a few seconds |
| Five deliberately false theorems in `mutants/` | **Each one refused** in the way its file expects, three of them with a counterexample | `./check.sh` |
| The code of `ciphers/src/` meets its contracts: no overflow, no index out of bounds, no panic, every loop ends, and each function returns what its `ensures` says. The proofs are in `ciphers/proofs/`: 6 loop invariants, and answers to the 21 goals that the default tactic leaves. | **Machine-checked.** Rattle's `theorem` step, where every goal of every function has to be answered, and its `typing` step both pass. | `./prove.sh`, which needs the full Rattle compiler. That has no prebuilt binary, and its bootstrap takes hours. With it, the script takes about 3 minutes the first time and 20 seconds after. |
| The demo program: `main` ends, doesn't panic and returns 0, so each of its 22 known-answer checks passes | **Machine-checked, with a verdict**: Rattle's check of `main`'s contract on the whole linked program. The executable that it compiles from the proved code exits with 0. | `./prove.sh --verdict`, which also checks the theorem of Rattle's own `core` library (7 minutes more the first time, 8 GiB) |
| The same proofs through Bazel, which is how Rattle means them to be run | **Not run.** `prove.sh` runs the compiler's steps with the arguments of Rattle's Bazel rules, by hand. | `bazel build //...` here, with `MODULE.bazel` and the two `BUILD.bazel` files |
| The Rattle code compiles with no Rattle compiler, and that executable gets every known answer right | **Run.** The demo exits with 0 after 22 checks. | `./run-demo.sh`, which uses Rattle's bootstrap pipeline: AnTT alone compiles the source. It checks no contract, no borrow and no overflow. |
| The Rust copy in `rust/` is the Rattle code as it is now, and rustc builds it | **Checked by the Rust build**, through the two hashes in each file. The same 22 checks pass as a Rust test. No proof is about what rustc makes of it. | `cargo test` in `rust/`, and `./to-rust.sh --check` |

So the chain is closed, from "decryption undoes encryption" as mathematics down to the function
`xtea::round_trip`, whose contract says `result ≡ (v0, v1)` and names no specification at all.
[How the proofs were checked](#how-the-proofs-were-checked) says with which compiler, what was tried to
see the prover refuse wrong code, and what is still open.

## The pieces

| Code (`ciphers/src/`) | Its contract says | Theorems about that (`ciphers/lemmas/`) |
| --- | --- | --- |
| `xtea::encrypt_block`, `decrypt_block` | The result is `specs.xtea.encrypt` / `decrypt` of the key and block | `decrypt_encrypt` and `encrypt_decrypt`: each undoes the other, so a key gives a permutation of the 2^64 blocks. `vector_1` to `vector_6`: the specification computes the published test vectors. `encrypt_words`: the result fits in two `u32`. |
| `xtea::round_trip` | `result ≡ (v0, v1)`, with no specification named | Follows from `decrypt_encrypt` and the two contracts above |
| `stream::xor_pad`, `xor_repeating`, `xtea_ctr` | The new bytes are `specs.stream.xor_with STREAM 0` of the old ones | `xor_with_involution`: applying any keystream twice gives the message back, so decryption is encryption. `two_time_pad`: two messages under one keystream leak their XOR. |
| `words::rotl`, `rotr` | The result is `specs.words.rotl32` / `rotr32`, for amounts from 1 to 31 | `rotr32_rotl32`, `rotl32_rotr32`: rotating there and back is the identity |
| `compare::ct_eq` | `(result ≡ true) ↔ (a.now ≡ b.now)` | `same_iff`: OR-ing the XORs of the bytes decides equality |

`demo/src/main.rt` runs all of them on known answers and returns the number of the first check that fails.
Its `main` carries `ensures { result ≡ 0 }`, which is proved: the build itself shows that every check
passes, before the program ever runs. The crate is marked `#![total]` like the ciphers, so `main` is also
proved to end. For the XTEA checks the proof cites the `vector_*` theorems. For the stream checks
`demo/proofs/Answers.antt` has the checker compute the specification on the demo's inputs, and the round
trips cite the lemmas of `lemmas/Stream.antt`. The rotation and comparison checks need no answer: the
default tactic proves them from the contracts alone.

## A tour of the language

### A contract

```rattle
pub fn encrypt_block(key: &[u32; 4], v0: u32, v1: u32) -> (u32, u32)
    ensures { result ≡ specs.xtea.encrypt key.now v0 v1 }
{
    let mut left = v0;
    let mut right = v1;
    let mut sum: u32 = 0;
    let mut round = 0;
    while round < ROUNDS {
        left = left.wrapping_add(low_mask(key, sum, right));
        sum = sum.wrapping_add(DELTA);
        right = right.wrapping_add(high_mask(key, sum, left));
        round += 1;
    }
    (left, right)
}
```

The body is Rust. The text in the braces after `ensures` is not: it is a proposition in **AnTT**, the proof
assistant that Rattle's contracts and proofs are written in, and it never runs. In it a `u32` is a natural
number, an array is a list, `key.now` is what the reference points to, and `specs.xtea.encrypt` is a
function from this crate's `specs/` folder, applied without parentheses. Between two propositions, `×`
means "and": `0 < amount × amount < 32` asks for both.

The crate's root says `#![total]`, so every function here also promises that it doesn't panic and that it
ends. For the loop above, that means giving a number that shrinks on every turn (`32 - round`).

### Operators are proof obligations

Rattle checks nothing at run time. Each of these is a goal that the build has to see proved:

| In the code | What has to be proved |
| --- | --- |
| `round += 1` | The sum fits in a `u32` |
| `key[(sum & 3) as usize]` | The index is below 4. There is no bounds check in the machine code. |
| `x << amount` in `rotl` | `amount < 32`, which is why `rotl` has a `requires` |
| `data[i] ^= pad[i]` in `xor_pad` | Both indices are in bounds, which is why it requires `length data.old ≤ length pad.now` |

`wrapping_add` has no such goal. Its contract in the standard library says what it returns,
`(self + other) % 2 ^ 32`, and `specs/Words.antt` uses the same formula.

### A specification

`ciphers/specs/Xtea.antt` is the whole of XTEA as arithmetic on natural numbers. One round:

```antt
unfoldable pub encrypt_round : List ℕ → State → State
encrypt_round key s =
    let v0 = add32 s.0 (low_mask key s.2 s.1) in
    let sum = add32 s.2 delta in
    let v1 = add32 s.1 (high_mask key sum v0) in
    (v0, v1, sum)
```

This is the file to read to learn what the crate promises. It is short, it has no loop and no machine
words, and nothing in it is trusted to be right just because it compiles: `lemmas/Xtea.antt` proves that
the function it defines is XTEA (the test vectors) and that it can be inverted.

### A theorem and its proof

```antt
pub decrypt_encrypt :
    (key : List ℕ) (v0 v1 : ℕ) → IsWord v0 → IsWord v1 →
    let c = encrypt key v0 v1 in decrypt key c.0 c.1 ≡ (v0, v1)
```

A theorem is a type and a proof is a term of that type, so proving is programming. There are no tactic
scripts. The proof of the round trip is built from three small facts:

1. `sub32 (add32 a b) b ≡ a` for 32-bit words. Its whole proof is the word `omega`, a decision procedure
   for linear arithmetic that sits where a term is expected.
2. One round of decryption undoes one round of encryption. Decryption never inverts a mask: it computes
   the same mask again from the half of the block that the round left alone, and subtracts it. That is the
   Feistel idea, and it is why the proof doesn't care what the mask function is.
3. Induction on the number of rounds, which in AnTT is a recursive function with a clause for `zero` and
   one for `suc n`.

The test vectors are proved by `refl`, "both sides compute to the same value", which makes the checker
itself run the 32 rounds:

```antt
-- key 00010203 04050607 08090a0b 0c0d0e0f, block 41424344 45464748, gives 497df3d0 72612cb5
pub vector_1 : encrypt test_key 1094861636 1162233672 ≡ (1232991184, 1918971061)
unfolding encrypt encrypt_rounds encrypt_round low_mask high_mask mix
vector_1 = refl
```

### One theorem for a family of ciphers

`specs/Stream.antt` takes the keystream as a parameter, a function from a position to a byte:

```antt
abbrev pub xor_with : (ℕ → ℕ) → ℕ → List ℕ → List ℕ
xor_with stream start [] = []
xor_with stream start (byte ∷ rest) = bit_xor byte (stream start) ∷ xor_with stream (suc start) rest
```

`xor_with_involution` is proved once, for every `stream`. The one-time pad, the repeating key and counter
mode over XTEA are three choices of that function, so each is its own inverse with a one-line proof.

### An invariant, and the goals that are left

For each function the compiler works out everything that has to hold and tries its default tactic on
each goal. In this crate that tactic alone proves every overflow, bounds and termination goal. What it
asks a person for is each loop's invariant, in `ciphers/proofs/Invariants.antt`:

```antt
abbrev pub xtea-encrypt_block {𝓁} : xtea-encrypt_block-given {𝓁, _}
xtea-encrypt_block = record {
  loop-round = λ now.
    (now.round ≤ 32)
    × (encrypt_rounds now.round now.key.now (now.args.v0, now.args.v1, 0) ≡ (now.left, now.right, now.sum));
  loop-round-measure = λ now. 32 - now.round;
}
```

After `round` turns, the three variables are the specification's state after `round` rounds. The measure
is the number that shrinks, which is why the loop ends.

The goals that the tactic leaves are printed with the facts that they may use, and answered by name in
`ciphers/proofs/Lib.antt`. Most answers are one line. They unfold a specification and let a tactic finish,
or they cite a lemma, from `lemmas/` where the mathematics already is, or from `proofs/Steps.antt`:

```antt
pub xtea-round_trip-returns {𝓁} : xtea-round_trip-returns-goal {𝓁}
xtea-round_trip-returns known =
    grind (decrypt_encrypt known.args.key.now known.args.v0 known.args.v1 known.ranges.v0 known.ranges.v1)
```

`known` holds what the body has established so far. Here that is the two calls' contracts, and the
theorem `decrypt_encrypt` does the rest. The longest answer is counter mode's, where the proof has to show
that the 32-bit counter in the code is the block number `i / 8` of the specification. That holds only
because the contract limits a message to 2^35 bytes. With the limit raised to 2^36 the proof no longer goes
through.

### The checker argues back

`mutants/` holds false statements with plausible proofs. When `sub32_add32` loses its bound on `b`, `omega`
doesn't just fail:

```
TacticRefused: in `sub32_add32`: `omega`: the goal does not follow from what it read.
All of that holds, and the goal fails, at `a` = 4294967295, `b` = 4294967297, ...
```

A comparison that skips the length check, a rotation that comes back one bit off, a keystream that is one
position late and a test vector with one bit flipped are refused in the same run.

## What the theorems don't say

- **Nothing here is about secrecy.** A cipher whose rounds did nothing would pass `decrypt_encrypt`, and a
  constant keystream passes `xor_with_involution`. The theorems say that the ciphers are *correct*: they
  lose no message, the XTEA specification gives the published test vectors, and the code has no
  out-of-bounds read, overflow or panic. That is the class of bug that has broken real
  cryptographic libraries, and it is what a tool like this can rule out.
- **One theorem is about insecurity.** `two_time_pad` proves that XOR-ing two ciphertexts made with the
  same keystream gives the XOR of the plaintexts, whatever the key. It is the reason counter mode must
  never reuse a nonce, stated as mathematics. It is also why `xtea_ctr` requires a message of at most
  2^35 bytes: past that its 32-bit counter wraps, and the message would reuse its own keystream.
- **`ct_eq` is not proved to run in constant time.** Rattle's contracts can't speak of timing or side
  channels yet, which its README lists as an open question. Its contract says that the loop can't accept a
  wrong tag, and `same_iff` proves that of the specification. The constant-time shape of the loop is a
  design choice that nothing checks.
- **XTEA is a teaching cipher.** Its 64-bit block is too small for modern use and it has related-key
  weaknesses. It is here because it is real, tiny, and has test vectors.

## The Rust side

Rattle has no package manager, and a Rust project can't depend on a Rattle crate. One way to still use
proved code from Rust is to keep it in Rattle, where it is proved, and give rustc a copy. This folder is set
up that way:

```
ciphers/src/xtea.rt     written and proved here, and the only file that anyone edits
        |  ./to-rust.sh
        v
rust/src/xtea.rs        generated, with the hash of xtea.rt and its own hash in its header
        |  cargo build, whose build.rs hashes both files again
        v
a build, or "error: ../ciphers/src/xtea.rt changed since src/xtea.rs was made from it"
```

The code is copied as it is, since Rattle's code is Rust in shape. What only Rattle reads is taken out:
the attributes `total`, `never_panics`, `unconfined` and `targets` go, and each function's clauses move into
its doc comment, so that rustdoc shows what the Rust caller has to keep:

```rust
// @generated by rt2rs.py from a Rattle file. Don't edit it: change the .rt file and convert again.
// rattle-source: words.rt
// rattle-sha256: the SHA-256 of words.rt, as 64 hex digits
// copy-sha256: the SHA-256 of this file's text below the header

// ..

/// Rotates `x` left by `amount` bits. The bits that leave at the top come back at the bottom.
#[inline]
///
/// # Contract
///
/// Stated in Rattle, in `words.rt`. Rust checks none of it, so a `requires` is the caller's duty.
///
/// ```text
/// requires { 0 < amount × amount < 32 }
/// ensures { result ≡ specs.words.rotl32 x amount }
/// ```
pub fn rotl(x: u32, amount: u32) -> u32
{
    (x << amount) | (x >> (32 - amount))
}
```

A line that only Rust needs is a comment in the Rattle file, `// rust: #![no_std]`, which the converter
uncomments. No proof covers such a line, so it may stand in two places only: above a file's first item, as
one inner attribute, and below its last line of code, as whole items. So it can add to the Rust copy, and
can't change a line of the code that Rattle proves. `demo/src/main.rt` uses that to become the Rust test
`rust/tests/demo/main.rs`: its last lines add a `#[test]` that calls `main` and expects 0, so the 22 known
answers are written once and run on both sides.

The converter reads lines and is no Rattle parser. It ends a clause exactly where Rattle does, and it stops
with an error at what it can't follow or has no Rust for: a block comment, a raw string, ghost code, a
`dialect` attribute and a few more, which the skill lists.

Three checks keep the two sides together:

- **`rust/build.rs`** hashes every `.rt` file and every copy, and compares them with the two hashes in the
  copy's header. A changed, new or deleted Rattle file fails `cargo build`, and so does a copy that was edited
  by hand or rewritten by a tool such as `cargo fix`. Cargo runs it again when a modification time is newer
  than its last run, so a change that keeps an old time (`cp -p`, `rsync -a`) waits for a clean build or the
  next check.
- **`./to-rust.sh --check`** converts again in memory and compares byte for byte. That also catches a copy
  whose text and hash were both changed.
- **The skill [`rattle-to-rust`](../../.claude/skills/rattle-to-rust/SKILL.md)** tells a coding agent to
  convert and test in the same change as any edit to a `.rt` file, and never to edit a copy. The converter
  and its tests live beside it.

A bigger Rust project takes the crate by path, `ciphers = { path = "formal-verification/rattle/rust" }`,
and calls `ciphers::xtea::encrypt_block` like any other function.

What carries over to Rust is that the algorithm meets its specification, for calls that meet each
`requires`. It is less than a Rattle build gives:

- A proof is about the Rattle file as Rattle compiles it. rustc compiles the copy, and no theorem covers
  that step.
- Rattle proves every `requires` at its own call sites. Nothing checks a Rust caller: `xor_pad` with a pad
  shorter than the data builds, and panics when it runs. `xtea_ctr` on more than 2^35 bytes builds too, and
  quietly reuses its keystream.
- The crate is proved for x86-64 Linux alone, as its `targets` line says. The copy builds for any target.
  A `#[cfg(..)]` is copied as written too: Rattle proves one choice of conditions, and Cargo may build another.
- All of it rests on the Rattle proofs, checked as [How the proofs were checked](#how-the-proofs-were-checked)
  says: by a stage 2 compiler that `prove.sh` drives, and not through Bazel.

Another route is to have Rattle's own backend compile the code, and export `extern "C"` functions for a
Rust or C program to link (`rattle/compiler/backend/abi/ffi/README.md` in Rattle's repository). Then rustc
is out of the picture for the proved code, and each exported function is proved against its contract like
any other. Rattle's documentation is plain about what stays unproved there too: nothing checks that the
foreign caller meets a `requires`, and the glue between the two languages is trusted. That is not set up
here.

## Running it

Clone Rattle next to this repository, which is where `MODULE.bazel` looks for it, or anywhere else, and
point `RATTLE_REPO` at it. From this repository's root:

```sh
git clone https://github.com/anthropics/rattle ../rattle
(cd ../rattle/antt && cargo build --release -p antt)     # the proof checker: about 20 minutes

RATTLE_REPO=$PWD/../rattle formal-verification/rattle/check.sh
```

```
== specs and theorems
...
src/Lemmas/Xtea.antt: 28 declaration(s) admitted, 0 rejected, 0 with holes
...
antt-project.json: 1 library checked together: 10 module(s), 75 declaration(s) admitted, 0 not, in 3.91 s
== mutants, each of which has to be refused
refused   CompareIgnoresLength: TacticRefused
refused   KeystreamOutOfStep: RewriteNoOccurrence
refused   RotationOffByOne: NoProofFound
refused   SubWithoutBound: TacticRefused
refused   WrongVector: TypeMismatch
ok
```

To check the code against its contracts, with the full Rattle compiler (`./bootstrap.sh` in Rattle's
`rattle/` folder builds it, and Rattle's README says what that takes):

```sh
RATTLE_REPO=$PWD/../rattle formal-verification/rattle/prove.sh --verdict
```

```
== Rattle's logic
checked
== core: its interface and contracts
checked
== ciphers: its interface and contracts (specs/ and lemmas/)
== ciphers: its theorem (proofs/), and the theorem's types
proved: every function of the ciphers crate meets its contract
== demo: its theorem, and the theorem's types
proved: the demo's functions meet their contracts, `main`'s among them, given the contracts of the crates below
== core: its theorem, which is Rattle's proof of its library (the long step)
checked
== core: its theorem's types
checked
== the logic of the platform
checked
== demo: the verdict
proved and compiled: .../rattle/build/proofs/demo.verdict
it ran, and its exit status is 0
ok
```

Without `--verdict` it stops after the demo's theorem. `RATTLE` names another compiler than the one that
the bootstrap leaves in the checkout.

To compile the Rattle code and run it, with no Rattle compiler:

```sh
RATTLE_REPO=$PWD/../rattle formal-verification/rattle/run-demo.sh    # about 25 minutes on 4 cores
```

```
ok: the demo exited with status 0, so every known answer came out right
```

That build is Rattle's own bootstrap path: a reference front end and a small backend, both written in
AnTT, take source to an x86-64 Linux executable. Its results are kept in `build/` in this folder, or in the
folder that `WORK` names. The path of this folder and the path of Rattle's checkout can't have a space in them.

The Rust side needs only Cargo and Python 3. The first build fetches `sha2`, which the build script hashes
with, and the crates below it.

```sh
formal-verification/rattle/to-rust.sh --check            # the copies are what the .rt files convert to
(cd formal-verification/rattle/rust && cargo test)       # builds only if the hashes match, then 22 checks
python3 -m unittest discover -s .claude/skills/rattle-to-rust    # the converter's own tests
```

## How the proofs were checked

The tool that checks code against contracts is the Rattle compiler itself, which has no prebuilt binary.
For this folder it was built from source, at Rattle's commit `3237c14` of 17 December 2026, on a machine
with 4 cores and 15 GiB of memory plus swap: about four and a half hours for stage 1 of its bootstrap and
50 minutes for stage 2.

**Stage 2, not the final compiler.** Stage 2 is the whole compiler with its prover, compiled by the
slower stage 1. The bootstrap goes on to rebuild the same source with itself three more times, for speed
and to compare the last two builds. Those stages were not run. The proofs here were checked by the stage 2
executable.

**By `prove.sh`, not by Bazel.** Rattle drives its proofs with Bazel, and the machine that this was done
on can't download Bazel. `prove.sh` runs the compiler's proof steps in Bazel's order, with the arguments
that Rattle's `bazel/proofs.bzl` gives them. It skips three things that Bazel would do:

- The `bodies` step, whose output a verdict takes as hints for its optimizer. So the executable here may
  be optimized differently. What is proved of it is the same.
- The second proof of each crate as `NAME.tests`, with its tests. Neither crate has a test in Rattle, and
  the script refuses to run if one is added.
- Bazel's sandbox. The script runs the compiler with an empty environment, as Bazel does, but it can't
  hide files from it.

`MODULE.bazel` and the two `BUILD.bazel` files follow Rattle's `tests/outside` example and have not been
run. For a checkout of Rattle that is not beside this repository, put
`common --override_module=rattle=/path/to/rattle/rattle` in a `user.bazelrc` in this folder.

**What a pass means.** Rattle's `docs/THREAT_MODEL.md` says what a verdict claims and what it trusts:
AnTT, the compiler's front end, the definitions of the logic, the contracts of the standard library, its
models of x86 and Linux, the `rattle` executable, and whatever drives the build. Here the last two are a
stage 2 executable, and `prove.sh` with the files that it keeps between runs. That page reports a fault
with stale files that let a false contract through when the steps were run by hand, and none under
Bazel. So the script runs this folder's steps again every time, empties each step's cache first, and
throws away what it kept of `core` when the compiler, the logic or `core` changes.

Given all that, every run of the verified demo has no undefined behavior, ends without a panic, and
returns 0. One exception is Rattle's own: a verified program may still stop by running out of stack or
memory. Rattle claims nothing about timing or side channels.

The library crate has no `main`, so it gets no verdict of its own: its theorem says that each function
meets its contract when its caller meets the `requires`. Rattle's advice is to rely on a library's
contracts only from a verified program, since some checks run only on a whole program. Here that program
is the demo, which calls every public function of `ciphers`.

**The prover was seen to refuse.** A proof that passes says little if nothing can fail. Each of these
changes makes the code, a contract or the demo wrong, and on a scratch copy `prove.sh` refused each one:

| Change | Where it was refused |
| --- | --- |
| `v >> 6` for `v >> 5` in `mix` | `mix`'s `ensures` |
| `key[(sum & 7) as usize]` in `low_mask`, which can read past the key's four words | The goal that the index is in bounds, and the `ensures` |
| `diff = a[i] ^ b[i]` for `diff \|= ..` in `ct_eq`, which forgets all bytes but the last | The loop's invariant is no longer kept |
| `xor_pad` stopping one byte early | The `ensures`, and the subtraction's own goal, since an empty message would underflow |
| `ROUNDS` of 31 | The `ensures` of `encrypt_block` and of `decrypt_block` |
| `xtea_ctr` allowing 2^36 bytes | The step of its proof that needs `i < 2 ^ 35`: past that the 32-bit counter wraps |
| One bit wrong in the first test vector that the demo expects | `xtea_checks`' `ensures` |
| The demo expecting counter mode to leave the message as it was | `stream_checks`' `ensures` |
| `loop {}` as the body of the demo's `main` | The loop's goals: it has no measure that shrinks. Without `#![total]` on the crate, this one passes. |

**To change the code.** `.rt` files, their proofs and their Rust copies change together. The scripts are
in this folder, and `prove.sh` needs `RATTLE_REPO`, as in [Running it](#running-it):

1. Edit the `.rt` file, and its contract if what it promises changes.
2. Run `./prove.sh`. A new goal that nothing answers is printed with the facts that it may use, and with
   the text of an answer to start from. Where an answer in `proofs/Lib.antt` no longer works, the error
   points at its tactic, often with values at which the goal fails. The compiler's `--trial` option of
   its `theorem` step, which Bazel's `NAME.dev` targets use, prints the same without the other steps.
3. Fix the invariant in `proofs/Invariants.antt` or the answer in `proofs/Lib.antt`. `skills/rattle/SKILL.md`
   in Rattle's repository is the guide. Never get a pass by weakening a contract. An edit to a
   specification needs `prove.sh` too: `check.sh` shows only that the theorems about the specifications
   still hold, and not that the code still computes them.
4. Run `./to-rust.sh` and `cargo test` in `rust/`, as [The Rust side](#the-rust-side) says.

**Still open.**

- A run through Bazel, and with the bootstrap's final compiler.
- Nothing is proved about timing, so `ct_eq`'s constant-time shape is unchecked.
- The Rust copy is the same code, and no proof is about what rustc makes of it.

## Layout

```
ciphers/
  src/        the code and its contracts (.rt): words, xtea, stream, compare
  specs/      what the contracts mean, in AnTT. This is the part to read.
  lemmas/     theorems about the specs, which other crates can import
  proofs/     that the code meets its contracts: the loops' invariants, and the goals' answers
demo/
  src/        a program that checks known answers and exits with 0
  proofs/     that it does: what the specifications compute on its inputs
mutants/      false theorems that the checker has to refuse
rust/         the Rust copy: src/ and tests/demo/ are generated, Cargo.toml and build.rs are not
check.sh      checks specs, lemmas and mutants with AnTT alone
prove.sh      checks the code against its contracts, with the Rattle compiler's prover
run-demo.sh   compiles the code with AnTT alone, proving nothing, and runs the demo
to-rust.sh    writes the Rust copies, or with --check compares them
```

The converter is `rt2rs.py` in [`.claude/skills/rattle-to-rust/`](../../.claude/skills/rattle-to-rust/), at
the repository's root, where a coding agent finds the skill.

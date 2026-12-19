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
specification. The status table below says how much of that chain is checked.

Rattle is a research preview: unaudited, unmaintained, and not for production. So is everything here.

## What is checked, and what is not yet

Read this table before anything else. The two halves of a Rattle proof are checked by different tools, and
only one of them runs on a small machine.

| Layer | Status | Checked by |
| --- | --- | --- |
| The specifications in `ciphers/specs/`, and the 44 theorems about them in `ciphers/lemmas/` | **Machine-checked.** 75 declarations accepted, no hole, no axiom. | `./check.sh`, which needs only the AnTT proof checker (a 20-minute Cargo build) and runs in a few seconds |
| Five deliberately false theorems in `mutants/` | **Each one refused** in the way its file expects, three of them with a counterexample | `./check.sh` |
| The Rattle code in `ciphers/src/` and `demo/src/` compiles, and the executable gets every known answer right | **Run, not proved.** The demo exits with 0 after 22 checks. | `./run-demo.sh`, which uses Rattle's bootstrap pipeline: AnTT alone compiles the source. It checks no contract, no borrow and no overflow. |
| The code meets its contracts: the loop invariants and the remaining goals, in each crate's `proofs/` | **Not checked, and not written.** | Needs the full Rattle compiler, whose bootstrap takes 4 to 6 hours on 12 cores with 32 GiB |

So today the mathematics is proved and the code runs, but the link between them, "this loop computes that
function", is still a claim in a contract. Closing it is the next step, and
[What is left](#what-is-left) says what it takes.

## The pieces

| Code (`ciphers/src/`) | Its contract says | Theorems about that (`ciphers/lemmas/`) |
| --- | --- | --- |
| `xtea::encrypt_block`, `decrypt_block` | The result is `specs.xtea.encrypt` / `decrypt` of the key and block | `decrypt_encrypt` and `encrypt_decrypt`: each undoes the other, so a key gives a permutation of the 2^64 blocks. `vector_1` to `vector_6`: the specification computes the published test vectors. `encrypt_words`: the result fits in two `u32`. |
| `xtea::round_trip` | `result ≡ (v0, v1)`, with no specification named | Follows from `decrypt_encrypt` and the two contracts above |
| `stream::xor_pad`, `xor_repeating`, `xtea_ctr` | The new bytes are `specs.stream.xor_with STREAM 0` of the old ones | `xor_with_involution`: applying any keystream twice gives the message back, so decryption is encryption. `two_time_pad`: two messages under one keystream leak their XOR. |
| `words::rotl`, `rotr` | The result is `specs.words.rotl32` / `rotr32`, for amounts from 1 to 31 | `rotr32_rotl32`, `rotl32_rotr32`: rotating there and back is the identity |
| `compare::ct_eq` | `(result ≡ true) ↔ (a.now ≡ b.now)` | `same_iff`: OR-ing the XORs of the bytes decides equality |

`demo/src/main.rt` runs all of them on known answers and returns the number of the first check that fails.
Its `main` carries `ensures { result ≡ 0 }`: once the code-level proofs exist, the build itself shows that
every check passes, before the program ever runs.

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
function from this crate's `specs/` folder, applied without parentheses.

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
  lose no message, they are the functions that the standards describe, and the code (once its proofs are
  done) has no out-of-bounds read, overflow or panic. That is the class of bug that has broken real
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

## What is left

The last row of the status table: the tool that checks code against contracts is the Rattle compiler
itself, and it has no prebuilt binary (`rattle/README.md` in Rattle's repository has the bootstrap).

With a compiler in `rattle/build/rattle`, the work is:

1. `bazel run //ciphers:ciphers.dev` from this folder. It prints each open goal with the facts it may use.
2. Give each loop its invariant in `ciphers/proofs/Invariants.antt`. For `encrypt_block` that is "after
   `round` turns, `(left, right, sum)` is `encrypt_rounds round key (v0, v1, 0)`", with the measure
   `32 - round`. For the stream ciphers it is "the first `i` bytes are those of `xor_with`, and the rest
   are untouched".
3. Answer the goals that the default tactic leaves in `ciphers/proofs/Lib.antt`. Most should be one call
   to a lemma that `ciphers/lemmas/` already proves: `round_trip` needs `decrypt_encrypt`, and `ct_eq`'s
   second clause needs `same_iff`.
4. The demo is a crate of its own, and a crate's proofs are its own too: `bazel run //demo:demo.dev`, and
   the answers go in `demo/proofs/`. `main`'s `result ≡ 0` needs the `vector_*` theorems for its XTEA
   checks and computations of the same kind for the others.
5. `bazel build //demo` then fails unless every proof checks, and the executable it writes is covered by
   Rattle's backend theorem down to the x86 bytes.

`MODULE.bazel` and the two `BUILD.bazel` files follow Rattle's `tests/outside` example and have not been
run, for the same reason. For a checkout of Rattle that is not beside this repository, put `common --override_module=rattle=/path/to/rattle/rattle` in a `user.bazelrc` in this folder.

## Layout

```
ciphers/
  src/        the code and its contracts (.rt): words, xtea, stream, compare
  specs/      what the contracts mean, in AnTT. This is the part to read.
  lemmas/     theorems about the specs, which other crates can import
demo/src/     a program that checks known answers and exits with 0
mutants/      false theorems that the checker has to refuse
check.sh      checks specs, lemmas and mutants with AnTT alone
run-demo.sh   compiles the code with AnTT alone, proving nothing, and runs the demo
```

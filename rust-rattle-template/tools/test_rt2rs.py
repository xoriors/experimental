"""Tests of rt2rs.py: python3 -m unittest discover -s .claude/skills/rattle-to-rust"""

import hashlib
import subprocess
import sys
import tempfile
import unittest
import unittest.mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import rt2rs  # noqa: E402

SCRIPT = Path(__file__).parent / "rt2rs.py"

ROTL = """\
/// Rotates `x` left.
#[inline]
pub fn rotl(x: u32, amount: u32) -> u32
    requires { 0 < amount × amount < 32 }
    ensures { result ≡ specs.words.rotl32 x amount }
{
    (x << amount) | (x >> (32 - amount))
}
"""


class Convert(unittest.TestCase):
    def test_clauses_move_into_the_doc_comment(self):
        rust = rt2rs.convert(ROTL, "words.rt")
        self.assertEqual(
            rust,
            """\
/// Rotates `x` left.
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
""",
        )

    def test_a_function_with_no_clause_is_copied_as_it_is(self):
        text = "fn double(x: u32) -> u32 {\n    x.wrapping_mul(2)\n}\n"
        self.assertEqual(rt2rs.convert(text, "a.rt"), text)

    def test_a_clause_may_have_a_name_and_several_lines(self):
        text = (
            "fn f(a: &[u8]) -> bool\n"
            "    ensures decides {\n"
            "        (result ≡ true) ↔ (a.now ≡ record { x = 1 }.x)\n"
            "    }\n"
            "{\n"
            "    true\n"
            "}\n"
        )
        rust = rt2rs.convert(text, "a.rt")
        self.assertIn("/// ensures decides {\n///     (result ≡ true) ↔ (a.now ≡ record { x = 1 }.x)\n/// }\n/// ```\nfn f(a: &[u8]) -> bool\n{\n", rust)
        # With no doc comment of its own, the contract starts the doc comment.
        self.assertTrue(rust.startswith("/// # Contract\n"))

    def test_a_signature_of_several_lines_keeps_its_clauses(self):
        text = "impl S {\n    pub fn f(\n        &self,\n        n: u32,\n    ) -> u32\n        requires { n < 4 }\n    {\n        n\n    }\n}\n"
        rust = rt2rs.convert(text, "a.rt")
        self.assertIn("    /// requires { n < 4 }\n    /// ```\n    pub fn f(\n        &self,\n        n: u32,\n    ) -> u32\n    {\n", rust)

    def test_a_declaration_in_a_trait_keeps_its_clauses(self):
        text = "trait T {\n    fn size(&self) -> usize\n        ensures { result ≡ 4 };\n    fn other(&self);\n}\n"
        rust = rt2rs.convert(text, "a.rt")
        self.assertIn("    /// ensures { result ≡ 4 }\n    /// ```\n    fn size(&self) -> usize;\n    fn other(&self);\n", rust)

    def test_a_declarations_semicolon_goes_before_a_comment(self):
        text = "trait T {\n    fn size(&self) -> usize // in bytes\n        ensures { result ≡ 4 };\n}\n"
        self.assertIn("    fn size(&self) -> usize; // in bytes\n}\n", rt2rs.convert(text, "a.rt"))

    def test_rattle_attributes_go(self):
        text = '#![targets("x86_64-linux")]\n#![total]\n\n#[total]\n#[inline]\nfn f() {}\n'
        self.assertEqual(rt2rs.convert(text, "a.rt"), "\n#[inline]\nfn f() {}\n")

    def test_a_rattle_attribute_takes_no_other_attribute_with_it(self):
        # The line stays, for rustc to refuse: taking it out would drop the `cfg` or the `allow` without a word.
        for text in [
            '#[targets("x86_64-linux")] #[cfg(test)]\nfn f() {}\n',
            '#![targets("x86_64-linux")] #![allow(dead_code)]\n',
            '#![targets(any("x86_64-linux"))]\n',
        ]:
            self.assertEqual(rt2rs.convert(text, "a.rt"), text, msg=text)
        # A comment after it goes with it.
        text = '#![targets("x86_64-linux", "aarch64-linux")] // the only ones\nfn f() {}\n'
        self.assertEqual(rt2rs.convert(text, "a.rt"), "fn f() {}\n")

    def test_a_rust_line_is_uncommented(self):
        text = (
            "//! A crate.\n\n#![total]\n// rust: #![no_std]\n// rust:\n// rust: #![forbid(unsafe_code)]\n"
            "fn f() -> bool {\n    false\n} // f\n\n"
            "// Only Rust reads the rest.\n// rust: #[test]\n// rust: fn t() {\n// rust:     assert!(!f());\n// rust: }\n"
        )
        self.assertEqual(
            rt2rs.convert(text, "a.rt"),
            "//! A crate.\n\n#![no_std]\n\n#![forbid(unsafe_code)]\n"
            "fn f() -> bool {\n    false\n} // f\n\n"
            "// Only Rust reads the rest.\n#[test]\nfn t() {\n    assert!(!f());\n}\n",
        )

    def test_an_inner_attribute_may_hold_a_bracket_in_a_string_and_end_in_a_comment(self):
        text = '// rust: #![doc = "a ] b"] // why\n// rust: #![cfg_attr(test, allow(unused))]\nfn f() {}\n'
        self.assertEqual(rt2rs.convert(text, "a.rt"), '#![doc = "a ] b"] // why\n#![cfg_attr(test, allow(unused))]\nfn f() {}\n')

    def test_a_rust_line_inside_an_item_is_refused(self):
        # It would make the Rust copy do something else than the code that Rattle proves.
        for text in [
            "fn f() -> bool {\n    // rust: return true;\n    false\n}\n",
            "fn f() -> bool {\n// rust: return true;\n    false\n}\n",
            "impl S {\n    fn f(&self) -> bool {\n        false\n    }\n// rust: #[cfg(test)]\n    fn g() {}\n}\n",
            # In the header such a line could give the function another body, or another signature.
            "fn f() -> bool\n    ensures { result ≡ false }\n// rust: { true } fn g() -> bool\n{\n    false\n}\n",
            "fn f(\n    x: u32,\n// rust: y: u32,\n) -> u32\n{\n    x\n}\n",
            # Above the first item it has to be an inner attribute, and below it items follow.
            "// rust: #[cfg(any())]\nfn f() {}\n",
            "fn f() {}\n// rust: #![no_std]\nfn g() {}\n",
            # The inner attribute takes nothing with it: what follows it on its line would reach the first item.
            "// rust: #![no_std] #[cfg(any())]\nfn f() -> bool {\n    false\n}\n// rust: fn f() -> bool { true }\n",
            "// rust: #![no_std] fn g() {}\nfn f() {}\n",
            "// rust: #![no_std] /*\nfn f() -> bool {\n    false\n}\n// rust: */ fn f() -> bool { true }\n",
            '// rust: #![doc = "\nfn f() {}\n// rust: "]\n',
            # One with a condition could take the file out of the Rust build.
            "// rust: #![cfg(any())]\nfn f() {}\n",
            "// rust: #![cfg_attr(all(), cfg(any()))]\nfn f() {}\n",
            # A clause is Rattle's code too.
            "trait T {\n    fn f() -> u32\n// rust: { 1 } fn g() -> u32\n        ensures { result ≡ 1 };\n}\n",
            # Indented, it would be inside something.
            "mod a {\n    fn f() {}\n}\n    // rust: mod t;\n",
        ]:
            with self.assertRaises(rt2rs.Unsupported, msg=text):
                rt2rs.convert(text, "a.rt")

    def test_a_clause_ends_where_rattle_ends_it(self):
        # A brace doesn't count in an AnTT comment, string, byte or escaped name.
        text = (
            "fn f(x: u32) -> u32\n"
            "    ensures {\n"
            "        -- the blocks {E(0), E(1), ..\n"
            "        result ≡ x  {- a { nested {- } -} comment -}\n"
            "    }\n"
            "    requires { \"{\" ≢ \"\\\"}\" × b'{' ≡ 123 × «a}b» ≡ x' }\n"
            "    ensures {\n"
            "        -- not the end }\n"
            "        result ≡ x\n"
            "    }\n"
            "{\n"
            "    x\n"
            "}\n"
            "\n"
            "fn g() -> u32 // }\n"
            "{\n"
            "    2\n"
            "}\n"
        )
        rust = rt2rs.convert(text, "a.rt")
        self.assertTrue(rust.endswith("/// ```\nfn f(x: u32) -> u32\n{\n    x\n}\n\nfn g() -> u32 // }\n{\n    2\n}\n"), msg=rust)
        self.assertIn("/// requires { \"{\" ≢ \"\\\"}\" × b'{' ≡ 123 × «a}b» ≡ x' }\n/// ensures {\n///     -- not the end }\n", rust)

    def test_a_literal_hides_no_code(self):
        for text in [
            "fn f<'a>(c: char, x: &'a u8) -> bool { c == '{' || c == '\"' || c == '\\'' } // not ghost\n",
            'fn f() -> &\'static str { "// { ghost" }\n',
        ]:
            self.assertEqual(rt2rs.convert(text, "a.rt"), text, msg=text)

    def test_a_word_like_a_clause_outside_a_header_is_code(self):
        for text in [
            # Inside the signature's brackets, where `always` is a struct's name.
            "pub fn buffer() -> [u8; count(&[\n    always { n: 1 },\n])]\n{\n    [0; 1]\n}\n",
            "fn f() {\n    let spec = S {\n        x: 1 };\n}\n",
            # In a body that shares the signature's line too: the body's brace is open there.
            "fn f(canceled: bool) -> u8 { if canceled { 1 } else { 0 } }\n",
            "fn kind(spec: Spec) -> u8 { match spec { Spec::A => 1 } }\n",
        ]:
            self.assertEqual(rt2rs.convert(text, "a.rt"), text, msg=text)

    def test_what_has_no_rust_counterpart_is_refused(self):
        for text in [
            "ghost { from native.List use get_elem? as item_at };\n",
            "fn f(n: u32, ghost limit: { ℕ }) {}\n",
            "fn f() {\n    prove! { 1 ≡ 1 };\n}\n",
            "fn f() -> u32 ensures { result ≡ 1 } { 1 }\n",
            "fn f() -> u32\n    ensures { result ≡ 1 } {\n    1\n}\n",
            "pub fn f(\n    n: u32,\n) -> u32 requires { n < 4 }\n{\n    n\n}\n",
            "fn f() -> u32 {\n    1 // one\rfn g() {}\n}\n",
            "fn f() {}\r\n",
            "#![dialect(Rust)]\nfn f(a: u32) -> u32 { a + 1 }\n",
            # What goes on to the next line would make that line start as something else than code.
            "fn f() -> u32 {\n    /* one\n    #[total] */ 1\n}\n",
            'const S: &str = r"a";\n',
            'const S: &core::ffi::CStr = cr#"a"#;\n',
            "asm fn f() {}\n",
            "impl S {\n    fn f(pin self) {}\n}\n",
            # A comment that was meant as a Rust-only line would leave its text out of the copy.
            "//rust: #![no_std]\nfn f() {}\n",
            "// rust:#![no_std]\nfn f() {}\n",
            # Inside brackets one of Rattle's attributes may be a macro's tokens.
            "macro_rules! pick {\n    (\n        #[unconfined]\n    ) => { 1 };\n}\n",
            'const S: &str = "a\n#[total]\n";\n',
            'extern "Rattle" {\n}\n',
            "fn f() -> u32\n    ensures { result ≡ 1\n",
        ]:
            with self.assertRaises(rt2rs.Unsupported, msg=text):
                rt2rs.convert(text, "a.rt")

    def test_a_comment_may_mention_what_is_refused(self):
        text = "/// Not ghost code, and no prove! either.\nfn f() {} // ghost\n"
        self.assertEqual(rt2rs.convert(text, "a.rt"), text)


class Sync(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.root = Path(self.folder.name)
        (self.root / "rattle" / "deep").mkdir(parents=True)
        (self.root / "rattle" / "words.rt").write_text(ROTL, encoding="utf-8")
        (self.root / "rattle" / "deep" / "inner.rt").write_text("pub fn one() -> u8 { 1 }\n", encoding="utf-8")

    def tearDown(self):
        self.folder.cleanup()

    def run_script(self, *options):
        return subprocess.run(
            [sys.executable, str(SCRIPT), *options, str(self.root / "rattle"), str(self.root / "rust")],
            capture_output=True,
            text=True,
        )

    def test_a_copy_has_its_sources_hash_and_the_same_path(self):
        self.assertEqual(self.run_script().returncode, 0)
        copy = (self.root / "rust" / "words.rs").read_text(encoding="utf-8")
        lines = copy.split("\n")
        self.assertEqual(lines[0], rt2rs.GENERATED)
        self.assertEqual(lines[1], "// rattle-source: words.rt")
        self.assertEqual(lines[2], "// rattle-sha256: " + hashlib.sha256(ROTL.encode()).hexdigest())
        self.assertEqual(lines[3], "// copy-sha256: " + hashlib.sha256("\n".join(lines[5:]).encode()).hexdigest())
        self.assertEqual(lines[4], "")
        self.assertTrue((self.root / "rust" / "deep" / "inner.rs").is_file())
        self.assertEqual(self.run_script("--check").returncode, 0)

    def test_check_fails_when_a_source_changed(self):
        self.run_script()
        (self.root / "rattle" / "words.rt").write_text(ROTL + "// more\n", encoding="utf-8")
        result = self.run_script("--check")
        self.assertEqual(result.returncode, 1)
        self.assertIn("words.rs is not what its .rt file converts to", result.stderr)

    def test_check_fails_when_a_copy_was_edited_or_is_missing(self):
        self.run_script()
        copy = self.root / "rust" / "words.rs"
        copy.write_text(copy.read_text(encoding="utf-8").replace("32 - amount", "31 - amount"), encoding="utf-8")
        self.assertEqual(self.run_script("--check").returncode, 1)
        copy.unlink()
        result = self.run_script("--check")
        self.assertEqual(result.returncode, 1)
        self.assertIn("words.rs is missing", result.stderr)

    def test_check_fails_when_a_line_feed_became_a_carriage_return(self):
        # rustc ends a plain `//` comment at a line feed only, so such an edit can comment out the line
        # below it. The check compares bytes, so it sees the edit wherever it is.
        self.run_script()
        copy = self.root / "rust" / "words.rs"
        made = copy.read_bytes()
        edited = made.replace(b"```\npub fn", b"```\rpub fn")
        self.assertNotEqual(edited, made)
        copy.write_bytes(edited)
        self.assertEqual(self.run_script("--check").returncode, 1)
        self.assertEqual(self.run_script().returncode, 0)
        self.assertEqual(copy.read_bytes(), made)

    def test_a_copy_without_its_source_is_removed(self):
        self.run_script()
        (self.root / "rattle" / "deep" / "inner.rt").unlink()
        self.assertEqual(self.run_script("--check").returncode, 1)
        self.assertEqual(self.run_script().returncode, 0)
        self.assertFalse((self.root / "rust" / "deep" / "inner.rs").exists())

    def test_a_file_written_by_hand_is_left_alone(self):
        (self.root / "rust").mkdir()
        mine = self.root / "rust" / "words.rs"
        mine.write_text("// mine\n", encoding="utf-8")
        result = self.run_script()
        self.assertEqual(result.returncode, 1)
        self.assertEqual(mine.read_text(encoding="utf-8"), "// mine\n")
        # One beside the copies, with no .rt file, is not a stale copy.
        mine.rename(self.root / "rust" / "by_hand.rs")
        self.assertEqual(self.run_script().returncode, 0)
        self.assertTrue((self.root / "rust" / "by_hand.rs").is_file())

    def test_an_editors_lock_beside_a_source_is_no_source(self):
        # Emacs marks a file that has unsaved changes with `.#NAME`, a link to nothing.
        try:
            (self.root / "rattle" / ".#words.rt").symlink_to("someone@host.1234")
        except (OSError, NotImplementedError):
            self.skipTest("no symbolic links here")
        result = self.run_script()
        self.assertEqual(result.returncode, 0, msg=result.stderr)
        self.assertEqual(self.run_script("--check").returncode, 0)
        self.assertFalse((self.root / "rust" / ".#words.rs").exists())

    def test_a_folder_that_cannot_be_listed_is_an_error_and_not_empty(self):
        # Taken for empty, it would make its files' copies look stale, and `sync` would remove them.
        with self.assertRaises(OSError):
            rt2rs.files_below(self.root / "missing", ".rt")
        self.run_script()

        def no_listing(folder, onerror=None, **_):
            onerror(PermissionError(13, "Permission denied", str(folder)))
            return iter(())

        with unittest.mock.patch.object(rt2rs.os, "walk", no_listing):
            with self.assertRaises(PermissionError):
                rt2rs.sync(self.root / "rattle", self.root / "rust", check=False)
        self.assertTrue((self.root / "rust" / "deep" / "inner.rs").is_file())

    def test_a_source_that_cannot_be_looked_at_is_an_error_and_not_gone(self):
        # A link to itself is no file to `Path.is_file`. Taken for gone, its copy would be removed.
        self.run_script()
        inner = self.root / "rattle" / "deep" / "inner.rt"
        inner.unlink()
        try:
            inner.symlink_to(inner)
        except (OSError, NotImplementedError):
            self.skipTest("no symbolic links here")
        result = self.run_script()
        self.assertEqual(result.returncode, 1, msg=result.stdout)
        self.assertTrue((self.root / "rust" / "deep" / "inner.rs").is_file())

    def test_a_link_to_a_folder_is_not_followed(self):
        try:
            (self.root / "rattle" / "linked").symlink_to(self.root / "rattle" / "deep", target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("no symbolic links here")
        self.assertEqual(self.run_script().returncode, 0)
        self.assertFalse((self.root / "rust" / "linked").exists())

    def test_an_odd_number_of_folders_is_refused(self):
        result = subprocess.run([sys.executable, str(SCRIPT), str(self.root / "rattle")], capture_output=True, text=True)
        self.assertEqual(result.returncode, 2)

    def test_rust_folders_that_overlap_are_refused(self):
        # Each pair would remove the other's copies as stale ones of its own.
        for other in [self.root / "rust", self.root / "rust" / "deep"]:
            result = self.run_script(str(self.root / "rattle" / "deep"), str(other))
            self.assertEqual(result.returncode, 2, msg=str(other))
            self.assertIn("overlap", result.stderr)
            self.assertFalse((self.root / "rust").exists())


if __name__ == "__main__":
    unittest.main()

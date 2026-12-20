//! Hand-written Rust that uses the proved core as a normal dependency.

/// Whether `given` is the tag we expected. The comparison itself is `vital::compare::ct_eq`, whose
/// contract says that it answers exactly "are these equal?".
pub fn tag_is_valid(expected: &[u8], given: &[u8]) -> bool {
    vital::compare::ct_eq(expected, given)
}

#[cfg(test)]
mod tests {
    use super::tag_is_valid;

    #[test]
    fn accepts_the_same_tag() {
        assert!(tag_is_valid(b"abcd", b"abcd"));
    }

    #[test]
    fn refuses_a_different_or_shorter_tag() {
        assert!(!tag_is_valid(b"abcd", b"abce"));
        assert!(!tag_is_valid(b"abcd", b"abc"));
        assert!(!tag_is_valid(b"", b"abcd"));
    }
}

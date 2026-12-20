//! Hand-written tests of the generated copy. Not generated, and not checked by build.rs.
use vital::compare::ct_eq;

#[test]
fn equal_slices_are_equal() {
    assert!(ct_eq(b"", b""));
    assert!(ct_eq(b"tag", b"tag"));
}

#[test]
fn any_difference_is_found() {
    assert!(!ct_eq(b"tag", b"tah"));
    assert!(!ct_eq(b"tag", b"ta"));
    assert!(!ct_eq(b"ta", b"tag"));
}

//! Classic bug: `(lo + hi) / 2` overflows. Verus refuses it. Expected: 1 error.
use vstd::prelude::*;
verus! {
pub fn mid(lo: usize, hi: usize) -> (r: usize)
    requires lo <= hi,
    ensures lo <= r <= hi,
{
    (lo + hi) / 2
}
} // verus!

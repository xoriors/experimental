//! Verified binary search over a sorted `Vec<u64>`.
//!
//! The postcondition says the result is *exactly* right: `Some(i)` means
//! `v[i] == k`, `None` means `k` occurs nowhere. No tests are involved: Verus
//! proves it for every possible input with an SMT solver.
use vstd::prelude::*;

verus! {

pub open spec fn sorted(v: Seq<u64>) -> bool {
    forall|i: int, j: int| 0 <= i <= j < v.len() ==> v[i] <= v[j]
}

pub fn binary_search(v: &Vec<u64>, k: u64) -> (r: Option<usize>)
    requires
        sorted(v@),
    ensures
        match r {
            Some(i) => i < v.len() && v[i as int] == k,
            None => forall|i: int| 0 <= i < v.len() ==> v[i] != k,
        },
{
    let mut lo: usize = 0;
    let mut hi: usize = v.len();
    while lo < hi
        invariant
            sorted(v@),
            lo <= hi <= v.len(),
            forall|i: int| 0 <= i < lo ==> v[i] < k,
            forall|i: int| hi <= i < v.len() ==> v[i] > k,
        decreases hi - lo,
    {
        // `(lo + hi) / 2` can overflow usize; Verus would reject it. This form is proved safe.
        let mid = lo + (hi - lo) / 2;
        if v[mid] == k {
            return Some(mid);
        } else if v[mid] < k {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    None
}

} // verus!

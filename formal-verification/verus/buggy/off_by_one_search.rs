//! Binary search with `lo = mid` instead of `lo = mid + 1`. It can loop forever.
//! Verus rejects it (the `decreases` measure does not shrink, and the invariant fails). Expected: errors.
use vstd::prelude::*;
verus! {
pub fn search(v: &Vec<u64>, k: u64) -> (r: Option<usize>)
    requires forall|i: int, j: int| 0 <= i <= j < v.len() ==> v[i] <= v[j],
    ensures match r { Some(i) => i < v.len() && v[i as int] == k, None => forall|i: int| 0 <= i < v.len() ==> v[i] != k },
{
    let mut lo: usize = 0;
    let mut hi: usize = v.len();
    while lo < hi
        invariant
            lo <= hi <= v.len(),
            forall|i: int| 0 <= i < lo ==> v[i] < k,
            forall|i: int| hi <= i < v.len() ==> v[i] > k,
        decreases hi - lo,
    {
        let mid = lo + (hi - lo) / 2;
        if v[mid] == k { return Some(mid); } else if v[mid] < k { lo = mid; } else { hi = mid; }
    }
    None
}
} // verus!

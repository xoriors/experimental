//! A fixed-capacity FIFO ring buffer, verified against a `Seq<u64>` model.
//!
//! `view()` is the abstract queue contents. Every operation states how it
//! changes that sequence, and the type invariant `wf` (head in range, length
//! within capacity) is proved to be preserved. Index arithmetic never overflows.
use vstd::prelude::*;

verus! {

use vstd::arithmetic::div_mod::{lemma_add_mod_noop, lemma_mod_sub_multiples_vanish, lemma_small_mod};

/// For `0 <= x < 2 * cap`, `x % cap` is `x` or `x - cap`: the wrap-around the
/// executable code does with a compare instead of `%`.
proof fn lemma_wrap(x: int, cap: int)
    requires
        0 < cap,
        0 <= x < 2 * cap,
    ensures
        x % cap == if x < cap { x } else { x - cap },
{
    if x < cap {
        lemma_small_mod(x as nat, cap as nat);
    } else {
        lemma_mod_sub_multiples_vanish(x, cap);
        lemma_small_mod((x - cap) as nat, cap as nat);
    }
}

pub struct RingBuffer {
    buf: Vec<u64>,
    head: usize,
    len: usize,
}

impl RingBuffer {
    pub closed spec fn wf(&self) -> bool {
        &&& self.buf.len() > 0
        &&& self.head < self.buf.len()
        &&& self.len <= self.buf.len()
    }

    pub closed spec fn cap(&self) -> nat {
        self.buf.len() as nat
    }

    /// Abstract contents, oldest first.
    pub closed spec fn view(&self) -> Seq<u64> {
        Seq::new(self.len as nat, |i: int| self.buf[(self.head + i) % (self.buf.len() as int)])
    }

    pub fn new(cap: usize) -> (r: RingBuffer)
        requires
            cap > 0,
        ensures
            r.wf(),
            r.cap() == cap,
            r@ == Seq::<u64>::empty(),
    {
        let mut buf = Vec::new();
        let mut i = 0;
        while i < cap
            invariant
                i <= cap,
                buf.len() == i,
            decreases cap - i,
        {
            buf.push(0);
            i += 1;
        }
        let r = RingBuffer { buf, head: 0, len: 0 };
        assert(r@ =~= Seq::<u64>::empty());
        r
    }

    pub fn is_empty(&self) -> (r: bool)
        requires
            self.wf(),
        ensures
            r == (self@.len() == 0),
    {
        self.len == 0
    }

    pub fn is_full(&self) -> (r: bool)
        requires
            self.wf(),
        ensures
            r == (self@.len() == self.cap()),
    {
        self.len == self.buf.len()
    }

    /// Push at the back. Fails (returns false, queue unchanged) when full.
    pub fn push(&mut self, x: u64) -> (ok: bool)
        requires
            old(self).wf(),
        ensures
            final(self).wf(),
            final(self).cap() == old(self).cap(),
            ok == (old(self)@.len() < old(self).cap()),
            ok ==> final(self)@ == old(self)@.push(x),
            !ok ==> final(self)@ == old(self)@,
    {
        if self.len == self.buf.len() {
            return false;
        }
        let cap = self.buf.len();
        // head < cap and len < cap, so head + len < 2 * cap; reduce without overflow.
        let tail = if self.head >= cap - self.len { self.head - (cap - self.len) } else { self.head + self.len };
        let ghost old_view = self@;
        proof {
            // tail == (head + len) % cap, and no existing element lives at that slot.
            lemma_wrap((self.head + self.len) as int, cap as int);
            assert forall|i: int| 0 <= i < self.len implies #[trigger] ((self.head + i) % (cap as int)) != tail as int by {
                lemma_wrap(self.head + i, cap as int);
            }
        }
        self.buf.set(tail, x);
        self.len += 1;
        assert(self@ =~= old_view.push(x));
        true
    }

    /// Pop from the front. `None` when empty.
    pub fn pop(&mut self) -> (r: Option<u64>)
        requires
            old(self).wf(),
        ensures
            final(self).wf(),
            final(self).cap() == old(self).cap(),
            match r {
                Some(x) => old(self)@.len() > 0 && x == old(self)@[0] && final(self)@ == old(self)@.drop_first(),
                None => old(self)@.len() == 0 && final(self)@ == old(self)@,
            },
    {
        if self.len == 0 {
            return None;
        }
        let x = self.buf[self.head];
        let cap = self.buf.len();
        let old_head = self.head;
        self.head = if self.head + 1 == cap { 0 } else { self.head + 1 };
        self.len -= 1;
        proof {
            // new head == (old_head + 1) % cap, so (new_head + i) % cap == (old_head + 1 + i) % cap.
            lemma_wrap(old_head + 1, cap as int);
            lemma_small_mod(old_head as nat, cap as nat); // slot 0 of the old view is buf[old_head]
            let c = cap as int;
            assert forall|i: int| 0 <= i < self.len implies #[trigger] ((self.head + i) % c) == (old_head + 1 + i) % c by {
                lemma_add_mod_noop(old_head + 1, i, c);
                lemma_add_mod_noop(self.head as int, i, c);
                lemma_small_mod(self.head as nat, cap as nat);
            }
        }
        assert(self@ =~= old(self)@.drop_first());
        Some(x)
    }
}

} // verus!

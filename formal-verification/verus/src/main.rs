//! Runs the verified code. `verus src/main.rs --compile` verifies every module and builds this binary.
mod binary_search;
mod ring_buffer;

use binary_search::binary_search;
use ring_buffer::RingBuffer;

fn main() {
    let v: Vec<u64> = vec![1, 3, 5, 7, 9, 11];
    println!("search 7  -> {:?}", binary_search(&v, 7));
    println!("search 4  -> {:?}", binary_search(&v, 4));

    let mut q = RingBuffer::new(3);
    for x in 1..=4u64 {
        println!("push {x} -> {}", q.push(x));
    }
    while let Some(x) = q.pop() {
        println!("pop -> {x}");
    }
    q.push(10);
    q.push(20);
    println!("pop -> {:?}", q.pop());
    q.push(30);
    q.push(40); // wraps around the end of the buffer
    println!("drain: {:?} {:?} {:?} {:?}", q.pop(), q.pop(), q.pop(), q.pop());
}

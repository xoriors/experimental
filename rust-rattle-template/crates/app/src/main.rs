fn main() {
    let mut args = std::env::args().skip(1);
    let (Some(expected), Some(given)) = (args.next(), args.next()) else {
        eprintln!("usage: app EXPECTED GIVEN");
        std::process::exit(2);
    };
    let ok = app::tag_is_valid(expected.as_bytes(), given.as_bytes());
    println!("{}", if ok { "valid" } else { "invalid" });
    std::process::exit(if ok { 0 } else { 1 });
}

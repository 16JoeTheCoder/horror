//! shared/constants.ts must declare every shared constant with the same value.
use std::collections::HashMap;

#[test]
fn typescript_constants_match_rust() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../shared/constants.ts");
    let src = std::fs::read_to_string(path).unwrap();
    let ts: HashMap<&str, f64> = src
        .lines()
        .filter_map(|l| {
            let (name, val) = l.strip_prefix("export const ")?.split_once(" = ")?;
            Some((name, val.trim_end_matches(';').parse().ok()?))
        })
        .collect();
    for (name, val) in horror_server::constants::ALL {
        let got = ts.get(name).unwrap_or_else(|| panic!("{name} missing from constants.ts"));
        assert!((got - val).abs() < 1e-6, "{name}: ts {got} != rust {val}");
    }
    assert_eq!(ts.len(), horror_server::constants::ALL.len(), "constants.ts declares extra constants");
}

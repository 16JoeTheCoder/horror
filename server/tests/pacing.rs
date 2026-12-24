use horror_server::pacing;

/// `shared/pacing.ts` is read as text: the table there is one object per line.
#[test]
fn the_table_is_the_same_on_both_sides() {
    let ts = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../shared/pacing.ts")).unwrap();
    let lines: Vec<&str> = ts.lines().filter(|l| l.trim_start().starts_with("{ players:")).collect();
    assert_eq!(lines.len(), pacing::SCALING.len());
    for (line, want) in lines.iter().zip(pacing::SCALING) {
        let want = serde_json::to_value(want).unwrap();
        for (k, v) in want.as_object().unwrap() {
            let at = line.split(&format!("{k}: ")).nth(1).unwrap_or_else(|| panic!("{k} is missing"));
            let nums = |s: &str| s.trim_matches(['[', ']', ' ', '}']).split(',').map(|n| n.trim().parse::<f64>().unwrap()).collect::<Vec<_>>();
            let got = nums(if at.starts_with('[') { at.split(']').next().unwrap() } else { at.split([',', '}']).next().unwrap() });
            let need: Vec<f64> = v.as_array().map_or_else(|| vec![v.as_f64().unwrap()], |a| a.iter().map(|x| x.as_f64().unwrap()).collect());
            assert!(got.len() == need.len() && got.iter().zip(&need).all(|(a, b)| (a - b).abs() < 1e-5), "{k}: {got:?} there, {need:?} here");
        }
    }
    let list = |name: &str| ts.split(&format!("const {name}: readonly string[] = [")).nth(1).unwrap().split("];").next().unwrap().matches("',").count() as u8;
    assert_eq!((list("PA_LINES"), list("EXCUSES")), (pacing::PA_LINES, pacing::EXCUSES));
    for (name, v) in [("SHIFT_STANDARD", pacing::SHIFT_STANDARD), ("SHIFT_QUICK", pacing::SHIFT_QUICK), ("OVERTIME_SEC", pacing::OVERTIME_SEC), ("HANDOVER_WARN", pacing::HANDOVER_WARN), ("DESK_LOCK_SEC", pacing::DESK_LOCK_SEC), ("DRILL_WARN", pacing::DRILL_WARN), ("DRILL_OPEN", pacing::DRILL_OPEN), ("EXCUSE_SEC", pacing::EXCUSE_SEC)] {
        assert!(ts.contains(&format!("{name} = {v}")), "{name} is not {v} there");
    }
}

//! shared/protocol.ts and server/src/protocol.rs must describe the same wire format. Both sources
//! are parsed for field names, message variants and string enums, so nobody has to keep samples.
use std::collections::{BTreeMap, BTreeSet};

type Fields = BTreeMap<String, BTreeSet<String>>;

fn read(p: &str) -> String {
    std::fs::read_to_string(format!("{}/{p}", env!("CARGO_MANIFEST_DIR"))).unwrap()
}

/// Removes comments and Rust attributes (serde renames are handled by the caller).
fn clean(src: &str) -> String {
    let mut out = String::new();
    let mut rest = src;
    while let Some(c) = rest.chars().next() {
        if rest.starts_with("//") {
            rest = rest.find('\n').map_or("", |i| &rest[i..]);
        } else if rest.starts_with("/*") {
            rest = &rest[rest.find("*/").unwrap() + 2..];
        } else if rest.starts_with("#[") {
            rest = &rest[close(rest, 1, '[', ']') + 1..];
        } else {
            out.push(c);
            rest = &rest[c.len_utf8()..];
        }
    }
    out
}

/// Index of the bracket that closes the one at `at`.
fn close(s: &str, at: usize, a: char, b: char) -> usize {
    let mut depth = 0;
    for (i, c) in s[at..].char_indices() {
        if c == a {
            depth += 1;
        } else if c == b {
            depth -= 1;
            if depth == 0 {
                return at + i;
            }
        }
    }
    panic!("unbalanced {a}{b}");
}

/// `name:` or `name?:` at bracket depth 0, after `sep` or the start.
fn names(body: &str) -> BTreeSet<String> {
    let (mut depth, mut word, mut out, mut in_type) = (0, String::new(), BTreeSet::new(), false);
    for c in body.chars() {
        match c {
            '{' | '[' | '<' | '(' => depth += 1,
            '}' | ']' | '>' | ')' => depth -= 1,
            ';' | ',' | '\n' if depth == 0 => {
                in_type = false;
                word.clear();
            }
            ':' if depth == 0 && !in_type => {
                let w = word.trim().trim_end_matches('?').trim_start_matches("pub ").trim();
                out.insert(w.trim_end_matches('_').to_owned());
                in_type = true;
            }
            _ if depth == 0 && !in_type => word.push(c),
            _ => {}
        }
    }
    out
}

/// Bodies of every `{head}Name... {{ ... }}` item.
fn items(src: &str, head: &str) -> Vec<(String, String)> {
    src.match_indices(head)
        .map(|(i, _)| {
            let after = &src[i + head.len()..];
            let open = after.find('{').unwrap();
            let name: String = after.chars().take_while(|c| c.is_alphanumeric()).collect();
            (name, after[open + 1..close(after, open, '{', '}')].to_owned())
        })
        .collect()
}

fn snake(s: &str) -> String {
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if c.is_uppercase() && i > 0 {
            out.push('_');
        }
        out.extend(c.to_lowercase());
    }
    out
}

/// Struct-like and unit variants of a Rust enum body. Newtype variants are skipped.
fn variants(body: &str, rename: impl Fn(&str) -> String) -> Fields {
    let mut out = Fields::new();
    let mut rest = body.trim_start();
    while !rest.is_empty() {
        let name: String = rest.chars().take_while(|c| c.is_alphanumeric()).collect();
        assert!(!name.is_empty(), "cannot parse enum body at {:?}", &rest[..rest.len().min(40)]);
        rest = rest[name.len()..].trim_start();
        match rest.chars().next() {
            Some('{') => {
                let end = close(rest, 0, '{', '}');
                out.insert(rename(&name), names(&rest[1..end]));
                rest = &rest[end + 1..];
            }
            Some('(') => rest = &rest[close(rest, 0, '(', ')') + 1..],
            _ => {
                out.insert(rename(&name), BTreeSet::new());
            }
        }
        rest = rest.trim_start().trim_start_matches(',').trim_start();
    }
    out
}

/// Inline `{ tag: 'x'; ... }` members of a TypeScript union.
fn union(ts: &str, name: &str, tag: &str) -> Fields {
    let start = ts.find(&format!("export type {name} =")).unwrap();
    let body = &ts[start + 13..];
    let body = &body[..body.find("export ").unwrap_or(body.len())];
    let lead = format!("{{ {tag}: '");
    let mut out = Fields::new();
    for (i, _) in body.match_indices(&lead) {
        let inner = &body[i + 1..close(body, i, '{', '}')];
        let id = inner.split('\'').nth(1).unwrap().to_owned();
        let mut f = names(inner);
        f.remove(tag);
        // `({ type: 'X' } & X)`: the payload interface is compared on its own.
        if f.is_empty() && body[i..].split('\n').next().unwrap().contains("} & ") {
            continue;
        }
        out.insert(id, f);
    }
    out
}

fn sources() -> (String, String) {
    let rs = read("src/protocol.rs");
    let rs = rs[..rs.find("#[cfg(test)]").unwrap()].to_owned();
    (clean(&read("../shared/protocol.ts")), clean(&rs))
}

#[test]
fn structs_match_interfaces() {
    let (ts, rs) = sources();
    let mut rust: Fields = items(&rs, "pub struct ").into_iter().map(|(n, b)| (n, names(&b))).collect();
    // Defined next to their data instead of in protocol.rs.
    for (file, ty, ts_name) in [("src/combat.rs", "WeaponDef", "WeaponInit"), ("src/characters.rs", "CharacterDef", "CharacterInit")] {
        let body = items(&clean(&read(file)), "pub struct ").into_iter().find(|(n, _)| n == ty).unwrap().1;
        rust.insert(ts_name.into(), names(&body));
    }
    let ts: Fields = items(&ts, "export interface ").into_iter().map(|(n, b)| (n, names(&b))).collect();
    assert!(ts.len() > 20, "parser found only {} interfaces", ts.len());
    assert_eq!(ts.keys().collect::<Vec<_>>(), rust.keys().collect::<Vec<_>>());
    for (n, f) in &ts {
        assert_eq!(f, &rust[n], "{n}: left is TypeScript, right is Rust");
    }
}

#[test]
fn messages_and_events_match() {
    let (ts, rs) = sources();
    let enums: BTreeMap<String, String> = items(&rs, "pub enum ").into_iter().collect();
    for (name, tag) in [("ClientMsg", "type"), ("ServerMsg", "type"), ("GameEvent", "kind")] {
        let rename = |s: &str| if tag == "kind" { snake(s) } else { s.to_owned() };
        let rust = variants(&enums[name], rename);
        assert!(!rust.is_empty());
        assert_eq!(union(&ts, name, tag), rust, "{name}: left is TypeScript, right is Rust");
    }
}

#[test]
fn string_enums_match() {
    let (ts, rs) = sources();
    let body = &rs[rs.find("wire_enum! {").unwrap()..];
    let body = &body[12..close(body, 11, '{', '}')];
    let rust: Fields = variants(body, |s| s.to_owned()).into_iter().map(|(n, _)| {
        let at = body.find(&format!("{n} {{")).unwrap() + n.len() + 1;
        let inner = &body[at + 1..close(body, at, '{', '}')];
        (n, inner.split(',').map(|v| snake(v.trim())).filter(|v| !v.is_empty()).collect())
    }).collect();
    assert_eq!(rust.len(), 25);
    for (name, want) in rust {
        let line = ts.split(&format!("export type {name} = ")).nth(1).unwrap_or_else(|| panic!("{name} missing in protocol.ts"));
        // One union may be built on another.
        let line = line[..line.find(';').unwrap()].to_owned();
        let line = if name == "EnemyKind" { let of = ts.split("export type ArchetypeId = ").nth(1).unwrap(); line.replace("ArchetypeId", &of[..of.find(';').unwrap()]) } else { line };
        let got: BTreeSet<String> = line.split('|').map(|v| v.trim().trim_matches('\'').to_owned()).collect();
        assert_eq!(got, want, "{name}: left is TypeScript, right is Rust");
    }
}

/// The props of Pinefall are drawn from a table in the client and bumped into from one in the server.
#[test]
fn every_prop_of_pinefall_stands_where_it_is_drawn() {
    let src = read("../client/src/world/props/landmarks.ts");
    let table = src.split("export const PLACES").nth(1).unwrap().split("\n];").next().unwrap();
    let field = |l: &str, k: &str| l.split(&format!(" {k}: ")).nth(1).and_then(|r| r.split([',', ' ', '}']).next()).and_then(|n| n.parse::<f32>().ok());
    let drawn: Vec<[f32; 2]> = table.lines().filter(|l| l.contains("kind:")).map(|l| [field(l, "x").unwrap(), field(l, "z").unwrap()]).collect();
    let boxes: Vec<[f32; 2]> = horror_server::maps::pinefall::props().collect();
    assert!(drawn.len() > 15 && drawn == boxes, "drawn {drawn:?}\nsolid {boxes:?}");
}

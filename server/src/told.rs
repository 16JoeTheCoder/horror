//! The snapshot for everybody in a room carries of each player only what is new.
use std::collections::HashMap;

use serde_json::{Map, Value};

use crate::protocol::{PlayerSnap, ServerMsg, Snapshot};

/// What everybody in a room has been told of each player, so that a snapshot need only carry what is new. The socket keeps the order and
/// loses nothing. `unpackSnapshot` in shared/whole.ts puts it together again.
#[derive(Default)]
pub struct Told(HashMap<u32, Map<String, Value>>);
impl Told {
    /// Whoever comes in has only a snapshot of this moment: the next one starts from nothing for all.
    pub fn forget(&mut self) {
        self.0.clear();
    }
    /// `w` = all of it, forget what came before. null = a field that has gone back to nothing.
    fn news(&mut self, players: &[PlayerSnap]) -> Vec<Value> {
        self.0.retain(|id, _| players.iter().any(|p| p.id == *id));
        players.iter().map(|p| {
            let Ok(Value::Object(now)) = serde_json::to_value(p) else { unreachable!("a struct is an object") };
            let news: Map<_, _> = match self.0.get(&p.id) {
                Some(was) => now.iter().filter(|(k, v)| *k == "id" || was.get(*k) != Some(v)).map(|(k, v)| (k.clone(), v.clone()))
                    .chain(was.keys().filter(|k| !now.contains_key(*k)).map(|k| (k.clone(), Value::Null))).collect(),
                None => now.iter().map(|(k, v)| (k.clone(), v.clone())).chain([("w".to_owned(), 1.into())]).collect(),
            };
            self.0.insert(p.id, now);
            Value::Object(news)
        }).collect()
    }
    /// The snapshot for everybody.
    pub fn json(&mut self, mut s: Snapshot) -> String {
        let news = self.news(&std::mem::take(&mut s.players));
        let mut text = ServerMsg::Snapshot(&s).json(); // without `players`: an empty list is left out
        text.pop();
        text.push_str(",\"players\":");
        text.push_str(&serde_json::to_string(&news).expect("protocol types always serialize"));
        text.push('}');
        text
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_what_is_new_about_a_player_is_told() {
        let mut room = crate::room::Room::new("AAAAA".into(), 1, false);
        room.sim.add_player(1, "auth-secret".into(), "Ann".into(), 0, 0, ([0.0; 3], 0.0));
        let (mut told, first) = (Told::default(), room.snapshot(true));
        let mut say = |hp: f32, fear: f32| { let mut s = first.clone(); (s.players[0].hp, s.players[0].fear) = (hp, fear); let v: serde_json::Value = serde_json::from_str(&told.json(s)).unwrap(); v["players"][0].clone() };
        let all = say(100.0, 0.5);
        assert_eq!((&all["w"], &all["name"], &all["fear"]), (&1.into(), &"Ann".into(), &0.5.into()));
        assert_eq!(say(100.0, 0.5), serde_json::json!({ "id": 1 }));
        assert_eq!(say(60.0, 0.0), serde_json::json!({ "id": 1, "hp": 60.0, "fear": null }));
        told.forget();
        let mut s = first.clone();
        s.players[0].hp = 60.0;
        assert!(told.json(s).contains("Ann"));
    }
}

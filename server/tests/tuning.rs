//! `/admin`: what may be turned, who may turn it, and that a match feels it. The values are shared by the whole program,
//! so everything here takes its turn.
use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard};

use horror_server::admin::allowed;
use horror_server::protocol::EnemyKind;
use horror_server::tune::{self, G, KNOBS, M, T};

static ONE: Mutex<()> = Mutex::new(());
struct Turn(#[allow(dead_code)] MutexGuard<'static, ()>);
impl Drop for Turn {
    fn drop(&mut self) {
        tune::set(&BTreeMap::new(), true).unwrap();
    }
}
fn turn() -> Turn {
    Turn(ONE.lock().unwrap_or_else(|e| e.into_inner()))
}
fn put(list: &[(&str, f32)]) -> usize {
    tune::set(&list.iter().map(|(k, v)| (k.to_string(), *v)).collect(), false).unwrap()
}

#[test]
fn every_knob_is_sound_and_starts_as_designed() {
    let _t = turn();
    let mut seen = std::collections::BTreeSet::new();
    for k in KNOBS.iter() {
        assert!(seen.insert(&k.key), "{} twice", k.key);
        assert!(k.min < k.max && k.step > 0.0 && (k.min..=k.max).contains(&k.default), "{k:?}");
        assert!(!k.label.is_empty() && !k.help.is_empty(), "{k:?}");
    }
    assert!(KNOBS.len() > 120, "{}", KNOBS.len());
    assert!(tune::changed().is_empty());
}

#[test]
fn an_index_finds_the_knob_of_that_name() {
    let _t = turn();
    put(&[("gun.shotgun.boss", 3.0), ("gun.rifle.damage", 77.0), ("mob.warden.speed", 9.0), ("mob.crawler.health", 31.0), ("pole.fix", 7.0)]);
    assert_eq!((tune::gun(3, G::Boss), tune::gun(0, G::Damage)), (3.0, 77.0));
    assert_eq!((tune::mob(EnemyKind::Warden, M::Speed), tune::mob(EnemyKind::Crawler, M::Health), tune::get(T::PoleFix)), (9.0, 31.0, 7.0));
    assert_eq!(tune::changed().len(), 5);
}

#[test]
fn values_are_clamped_and_nonsense_is_ignored() {
    let _t = turn();
    assert_eq!(put(&[("player.hurt_all", 99.0), ("mob.cap", 500.0), ("player.bleedout", f32::NAN), ("no.such", 1.0)]), 2);
    assert_eq!((tune::get(T::HurtAll), tune::get(T::MobCap), tune::get(T::Bleedout)), (5.0, 35.0, 35.0));
}

#[test]
fn the_page_opens_only_for_its_owner() {
    let key = Some("a-long-enough-key");
    assert!(allowed(key, key, true, false).is_ok());
    assert!(allowed(key, Some("a-long-enough-kez"), false, true).is_err());
    assert!(allowed(key, None, false, true).is_err(), "a key counts at home too");
    assert!(allowed(Some("short"), Some("short"), false, true).is_err());
    assert!(allowed(None, None, false, true).is_ok(), "at home, developing");
    assert!(allowed(None, None, false, false).is_err());
    assert!(allowed(None, None, true, true).is_err(), "never on a public server without a key");
}

#[test]
fn a_change_is_kept_on_disk_and_read_again() {
    let _t = turn();
    // Stays there: the other tests of this program write to it from now on.
    let file = std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join("tuning.json");
    std::fs::write(&file, r#"{"player.bleedout": 50, "gone.since": 3}"#).unwrap();
    tune::open(file.clone());
    assert_eq!(tune::get(T::Bleedout), 50.0);
    put(&[("gun.frag", 200.0)]);
    let kept: BTreeMap<String, f32> = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
    assert_eq!(kept, BTreeMap::from([("gun.frag".into(), 200.0), ("player.bleedout".into(), 50.0)]));
}

#[test]
fn a_match_feels_it_at_once() {
    use horror_server::combat;
    use horror_server::enemies::{EnemySystem, Hit};
    use horror_server::{maps, sim::Sim};
    use rapier3d::prelude::Vector;
    let _t = turn();
    let mut sim = Sim::new(std::sync::Arc::new(maps::build(horror_server::protocol::MapId::Flat, 7)));
    for i in 0..2u32 {
        sim.add_player(i + 1, format!("a{i}"), format!("P{i}"), i as u8, i as u8, ([i as f32 * 3.0, 0.03, 0.0], 0.0));
    }
    let mut hurt = |by: u32| {
        sim.players[0].hp = 100.0;
        combat::damage(&mut sim, 0, by, 0, 20.0, Vector::ZERO, Vector::X, 0.0, 0.0);
        100.0 - sim.players[0].hp
    };
    assert_eq!((hurt(0), hurt(2)), (20.0, 8.0));
    put(&[("player.hurt_all", 2.0), ("player.friendly_fire", 0.0)]);
    assert_eq!((hurt(0), hurt(2)), (40.0, 0.0));

    // Bosses: health when they appear, and what a gun does to them.
    let mut en = EnemySystem::new(&sim.data);
    let full = |en: &EnemySystem, id| en.get(id).unwrap().hp;
    let a = en.spawn(&sim, EnemyKind::Brute, Vector::new(20.0, 0.0, 20.0)).unwrap();
    put(&[("mob.brute.health", 1240.0)]);
    let b = en.spawn(&sim, EnemyKind::Brute, Vector::new(-20.0, 0.0, 20.0)).unwrap();
    assert!((full(&en, b) / full(&en, a) - 2.0).abs() < 1e-3);
    let wound = |en: &mut EnemySystem, sim: &mut Sim| {
        let e = en.get(b).unwrap();
        let (before, at) = (e.hp, e.pos + Vector::Y * 1.4);
        sim.enemy_hits.push(Hit { id: b, by: 1, weapon: 1, dmg: 20.0, at, dir: Vector::Z, knock: 0.0 });
        en.tick(sim, 1.0 / 30.0);
        before - en.get(b).unwrap().hp
    };
    // A brute is no boss: only the two at the end of a chapter are.
    let plain = wound(&mut en, &mut sim);
    put(&[("gun.rifle.boss", 5.0)]);
    assert!(plain > 0.0 && (wound(&mut en, &mut sim) - plain).abs() < 1e-3);
    put(&[("mob.cap", 2.0)]);
    assert!(en.spawn(&sim, EnemyKind::Crawler, Vector::new(0.0, 0.0, 30.0)).is_none(), "full");
}

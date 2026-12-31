//! CS19: whoever came along on the boat matters in the next chapter.
use horror_server::auth::Identity;
use horror_server::constants::*;
use horror_server::director::Loot;
use horror_server::protocol::*;
use horror_server::room::Room;

fn next_chapter(saved: u32, stowaways: u32) -> Room {
    let mut room = Room::new("BOATS".into(), 7, true);
    let (tx, mut rx) = tokio::sync::mpsc::channel(4096);
    room.join(Identity { auth_id: "a0".into(), name: "P0".into() }, 1, tx).unwrap();
    std::thread::spawn(move || while rx.blocking_recv().is_some() {});
    room.mode = Mode::Story2;
    (room.saved, room.stowaways) = (saved, stowaways);
    room.start_match();
    room.enemies.npcs.clear();
    room
}

#[test]
fn a_person_leaves_something_and_what_was_none_gets_off_in_the_next_chapter() {
    let near = |r: &Room| r.sim.drops.iter().filter(|d| matches!(d.what, Loot::Scrap(40) | Loot::Torch) && (d.pos - r.sim.players[0].m.pos).length() < 5.0).count();
    let mut mimics = [0, 0];
    for (k, stow) in [0, 1].into_iter().enumerate() {
        let mut room = next_chapter(1 - stow, stow);
        assert_eq!(near(&room), if stow == 0 { 2 } else { 0 });
        assert_eq!(room.saved, 0, "thanked twice");
        let mut left = room.stowaways;
        for _ in 0..110 * TICK_HZ {
            room.sim.players[0].hp = MAX_HP;
            room.tick();
            if room.stowaways < left {
                left = room.stowaways;
                mimics[k] += 1;
                assert!(room.enemies.list.iter().any(|e| e.kind == EnemyKind::Mimic));
            }
        }
    }
    assert_eq!(mimics, [0, 1]);
}

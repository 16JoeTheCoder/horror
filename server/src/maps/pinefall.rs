//! Pinefall Quarantine, first stone: terrain, woods, the ranger cabin by the camp and the generator shed.
//! CS08 adds the tower, the bunker, the pier and the story.
use super::*;
use InteractKind as I;

pub fn build(seed: u32) -> WorldData {
    let mut rng = Rng::new(seed ^ 0x9149_EFA1);
    let mut w = terrain(MapId::Pinefall, &mut rng);
    w.seed = seed;
    let zones = &def(MapId::Pinefall).zones;
    let [cx, cz, _] = zones["camp"];
    let [gx, gz, _] = zones["generator"];
    let y = w.height_at(cx, cz);
    w.fire([cx, y, cz]);
    w.spawns = ring(&w, cx, cz, 5.0);

    use BreakableKind::*;
    let door = |side, at| Opening { side, at, half: 0.55, sill: 0.0, top: 2.1, fill: Some(Door) };
    let window = |side, at| Opening { side, at, half: 0.6, sill: 1.0, top: 1.9, fill: Some(Window) };
    let cabin = House { x: cx + 1.0, z: cz - 9.0, turn: 0, half: [2.6, 1.3, 2.0] };
    cabin.raise(&mut w, &[door(0, 1.5), window(0, -1.0), window(1, 0.0), window(3, 0.4)]);
    let p = cabin.inside(&w, 0.6, 1.5, 1.95);
    w.interact(I::Note, "rules", p, 0.0);
    let p = cabin.inside(&w, -1.6, 0.9, -1.4);
    w.interact(I::Note, "ranger1", p, 0.6);
    let p = cabin.inside(&w, 0.4, 0.95, -1.6);
    w.interact(I::Radio, "cabin", p, 0.0);

    let shed = House { x: gx, z: gz, turn: 1, half: [2.2, 1.25, 2.6] };
    shed.raise(&mut w, &[door(0, 0.5), window(1, 0.6)]);
    let fuse = shed.inside(&w, -2.05, 1.0, -1.0);
    w.breakable(Fusebox, fuse, [0.3, 0.4, 0.12], shed.yaw() + std::f32::consts::FRAC_PI_2);
    let p = shed.inside(&w, -1.7, 1.2, -1.0);
    w.interact(I::FuseSlot, "generator", p, shed.yaw());
    let p = shed.inside(&w, 1.9, 1.3, -1.6);
    w.interact(I::Switch, "floodlights", p, shed.yaw());
    let p = cabin.inside(&w, -2.0, 0.8, 1.2);
    w.interact(I::Fuse, "generator", p, 0.0);
    for (dx, dz) in [(5.5, 4.0), (-5.0, 5.0)] {
        let (x, z) = (gx + dx, gz + dz);
        let y = w.height_at(x, z);
        w.breakable(Floodlight, [x, y, z], [0.35, 1.6, 0.35], f32::atan2(-dx, -dz));
    }
    forest(&mut w, &mut rng, 60, 420);
    w
}

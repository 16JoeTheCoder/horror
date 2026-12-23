//! The dead do not stay where they fell. Out of sight for long enough, a body is dragged to the nearest hole in the ground,
//! or stood up behind a window. Nobody ever sees it move.
use super::*;
use crate::protocol::ZoneKind;

/// Seconds without a single living eye on it.
const ALONE: f32 = 20.0;
const LOOK: u64 = 6;
const FAR: [f32; 2] = [9.0, 75.0];
/// Metres between two points of the trail, and how many there are at most.
const STEP: f32 = 1.3;
const TRAIL: usize = 60;

impl EnemySystem {
    pub(super) fn hoard(&mut self, sim: &mut Sim) {
        if !sim.tick.is_multiple_of(LOOK) {
            return;
        }
        for i in 0..sim.players.len() {
            let p = &sim.players[i];
            if !p.dead || !p.connected || p.propped != 0 || p.m.pos.y < sim.data.pit + 2.0 {
                continue;
            }
            let (at, pid) = (p.m.pos, p.pid);
            let watched = self.in_view(sim, at);
            let t = &mut sim.players[i].unseen;
            *t = if watched { 0.0 } else { *t + LOOK as f32 * DT };
            if *t < ALONE {
                continue;
            }
            // The next try is in five seconds.
            *t = ALONE - 5.0;
            let Some((to, yaw, pose)) = self.larder(sim, at) else { continue };
            let Some(path) = self.trail(sim, at, to) else { continue };
            sim.teleport(i, ([to.x, to.y + 0.02, to.z], yaw));
            sim.players[i].propped = pose;
            sim.events.push(GameEvent::Hoard { target: pid, path, pose: if pose == 1 { "sit" } else { "stand" } });
        }
    }

    /// Where it ends up: place, the way it faces, 1 = sitting, 2 = standing at a window.
    fn larder(&mut self, sim: &mut Sim, from: Vector) -> Option<(Vector, f32, u8)> {
        let stand = sim.rng.f() < 0.4;
        let mut spots: Vec<(Vector, f32, u8)> = vec![];
        for z in sim.data.zones.iter().filter(|z| matches!(z.kind, ZoneKind::Crypt | ZoneKind::Cave | ZoneKind::Mine | ZoneKind::Trench | ZoneKind::Chapel)) {
            for k in 0..6 {
                let a = k as f32 * 1.05;
                let p = [z.p[0] + a.sin() * z.half[0] * 0.7, z.p[2] + a.cos() * z.half[2] * 0.7];
                spots.extend(self.nav.nearest(p, 0).map(|q| (Vector::new(q[0], 0.0, q[1]), a + std::f32::consts::PI, 1)));
            }
        }
        for b in sim.data.breakables.iter().filter(|b| b.kind == crate::protocol::BreakableKind::Window) {
            // Behind the glass, looking out. Which side is inside, the roof knows.
            for s in [1.0f32, -1.0] {
                let p = [b.p[0] + b.yaw.sin() * 0.75 * s, b.p[2] + b.yaw.cos() * 0.75 * s];
                if sim.data.indoors_at(p[0], p[1]) && self.nav.walkable(p, 0) {
                    spots.push((Vector::new(p[0], 0.0, p[1]), heading(Vector::new(p[0], 0.0, p[1]), b.p.into()), 2));
                }
            }
        }
        let taken: Vec<Vector> = sim.players.iter().filter(|p| p.propped != 0).map(|p| p.m.pos).collect();
        spots.iter_mut().for_each(|s| s.0.y = sim.data.height_at(s.0.x, s.0.z));
        spots.retain(|s| {
            let d = dist2(s.0, from);
            d > FAR[0] && d < FAR[1] && taken.iter().all(|t| dist2(*t, s.0) > 1.2) && !self.in_view(sim, s.0)
        });
        // The nearest of the kind it is in the mood for, and any other if there is none.
        spots.into_iter().min_by(|a, b| ((a.2 == 2) != stand, dist2(a.0, from)).partial_cmp(&((b.2 == 2) != stand, dist2(b.0, from))).unwrap())
    }

    /// The way it was dragged. None = no way there, so it was not.
    fn trail(&mut self, sim: &Sim, from: Vector, to: Vector) -> Option<Vec<[f32; 3]>> {
        let (mut at, mut out) = (flat(from), vec![]);
        for k in 0..400 {
            let d = (at[0] - to.x).hypot(at[1] - to.z);
            if k % 4 == 0 || d < 1.0 {
                out.push([at[0], sim.data.height_at(at[0], at[1]), at[1]]);
            }
            if d < 1.0 {
                // Its last metres are the ones people find.
                let skip = out.len().saturating_sub(TRAIL);
                return Some(out.split_off(skip));
            }
            let [x, z] = self.nav.steer(at, flat(to), 0)?;
            at = [at[0] + x * STEP / 4.0, at[1] + z * STEP / 4.0];
            self.nav.resolve(&mut at, 0.35);
        }
        None
    }
}

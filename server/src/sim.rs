//! Authoritative simulation: player motion, crouch, rolls, props. Weapons live in `combat.rs`.
//! `step_motion` is mirrored line for line by `client/src/fps/Prediction.ts`.
use std::collections::{BTreeSet, HashMap, VecDeque};
use std::sync::Arc;

use rapier3d::control::{CharacterAutostep, CharacterLength, KinematicCharacterController};
use rapier3d::parry::query::ShapeCastOptions;
use rapier3d::prelude::*;

use crate::tune::{self, T};
use crate::voices;
use crate::arms;
use crate::breakables::Breakable;
use crate::build::Structure;
use crate::carry;
use crate::characters;
use crate::combat::{self, Projectile, WEAPONS};
use crate::constants::*;
use crate::design::DESIGN;
use crate::director::Drop;
use crate::enemies::{Hit, Target, Threat};
use crate::fear;
use crate::interact;
use crate::noise::NoiseEventBus;
use crate::pacing::run;
use crate::protocol::{GameEvent, InputFrame, PlayerSnap, PropSnap, VoiceBadge};
use crate::toys;
use crate::vehicle::{self, Cart};
use crate::world::{self, G_FLOOR, G_LEVEL, G_PLAYER, G_PROP, G_STATIC, PropKind, Rng, WorldData, groups};

/// Predicted by the owning client, so every field is in the snapshot.
#[derive(Debug, Clone)]
pub struct Motion {
    /// Feet.
    pub pos: Vector,
    pub vel: Vector,
    pub yaw: f32,
    pub pitch: f32,
    pub height: f32,
    pub grounded: bool,
    pub roll_dir: i8,
    pub roll_t: f32,
    pub roll_cd: f32,
    pub roll_v: [f32; 2],
    /// Seconds of reduced ground control after a knockback.
    pub stagger: f32,
    /// Breath for running that is gone, and seconds until it comes back. See `pacing::run`.
    pub tired: f32,
    pub rest: f32,
}

impl Motion {
    pub fn at(pos: [f32; 3], yaw: f32) -> Self {
        Motion {
            pos: Vector::from(pos),
            vel: Vector::ZERO,
            yaw,
            pitch: 0.0,
            height: STAND_HEIGHT,
            grounded: true,
            roll_dir: 0,
            roll_t: 0.0,
            roll_cd: 0.0,
            roll_v: [0.0; 2],
            stagger: 0.0,
            tired: 0.0,
            rest: 0.0,
        }
    }
    pub fn crouched(&self) -> bool {
        self.height < STAND_HEIGHT - 0.01
    }
}

#[derive(Debug, Clone)]
pub struct PlayerState {
    pub pid: u32,
    pub auth_id: String,
    pub name: String,
    pub char_id: u8,
    pub slot: u8,
    pub ready: bool,
    pub connected: bool,
    pub disconnected_tick: u64,
    /// CS19. A companion (`companion.rs`): everything a player is, except a person. Nothing is measured by them.
    pub bot: bool,
    /// The gun hangs on its sling.
    pub slung: bool,

    pub queue: VecDeque<InputFrame>,
    pub budget: u32,
    pub starved: u32,
    pub input: InputFrame,
    pub ack: u32,

    pub m: Motion,
    pub hp: f32,
    pub downed: bool,
    pub dead: bool,
    pub bleedout: f32,
    pub revive: f32,
    pub reviving: bool,

    /// 0 rifle, 1 pistol, 2 pipe (wire slots are 1-based).
    pub weapon: usize,
    pub mag: [u16; 4],
    pub reserve: [u16; 4],
    /// Parts on each gun, see `arms.rs`.
    pub atts: [u8; 4],
    pub has_shotgun: bool,
    pub jammed: bool,
    pub shots: u32,
    pub fire_cd: f32,
    pub reload_t: f32,
    /// How far a jam is hammered free, 0..1, how long nobody has hit it, and how long ago the last blow was.
    pub clear_t: f32,
    pub jam_idle: f32,
    pub tap_t: f32,
    pub last_shot: f32,
    /// Dead: seconds until a lamp can be touched again.
    pub ping_cd: f32,
    /// This reload has had its one try.
    pub tapped: bool,

    pub light: bool,
    pub torch: crate::torch::Torch,
    pub voice_level: u8,
    /// False while muted or without a microphone.
    pub mic: bool,
    /// Said in the lobby that they have none. Everybody sees it.
    pub no_mic: bool,
    /// Walkie switched off, and seconds until it can give them away again. See `voices.rs`.
    pub radio_off: bool,
    pub leak_cd: f32,
    /// 0 fresh .. 1 out of air, and seconds of gasping after that.
    pub breath: f32,
    pub gasp_t: f32,
    pub limb_mask: u16,

    /// 0..1, see `fear.rs`.
    pub fear: f32,
    /// 0 clean .. 1 shattered.
    pub lens: f32,
    /// Seconds a recent hit keeps scaring.
    pub hurt_t: f32,
    /// What the silence adds to fear, and the fear a silence pocket holds it at. Written by `dread.rs`.
    pub dread: f32,
    pub hush: f32,
    /// Seconds left of a mag-check. It started with a key press and blocks the trigger.
    pub mag_t: f32,
    /// Dead Air: monster id this dead player speaks through, 0 = none. Set by `enemies.rs`.
    pub haunts: u32,
    /// Player id, 0 = none (CS05).
    pub carried_by: u32,
    pub carrying: u32,
    /// Cart id, 0 = on foot, and seat 0..4 with 0 at the wheel (CS07).
    pub vehicle: u32,
    pub seat: u8,
    /// Monster that holds this player, and seconds until one may lift or drag them again. See `grab.rs`.
    pub grabbed_by: u32,
    pub grab_cd: [f32; 2],
    /// Seconds left on the ground after falling over something, until it can happen again, and where the last look was. See `trip.rs`.
    pub trip_t: f32,
    pub trip_cd: f32,
    pub trip_from: Vector,
    /// Seconds left in a bear trap, traps in the pocket, and speaking through the PA right now. See `toys.rs`.
    pub snare_t: f32,
    pub traps: u8,
    pub on_air: bool,
    /// Cameras on the two screens in front of this one, 0 = not at the desk.
    pub cctv: [u8; 2],
    /// Fuse core in both hands, by its drop id. See `story.rs`.
    pub core: u32,
    /// Hiding in this one; something saw them get in; and whether they can be found right now. See `locker.rs`.
    pub locker: u32,
    /// Where something has put this body, and for how long nobody alive has looked at it. See `hoard.rs`.
    pub propped: u8,
    pub unseen: f32,
    pub found: Option<bool>,
    pub shows: bool,
    /// Seconds something has stood at the door of the locker, listening.
    pub listened: f32,
    /// Flares and grenades, the kind asked for, and seconds until the next throw.
    pub nades: [u8; 2],
    pub throw_press: u8,
    pub throw_cd: f32,
    /// F and G went down since `interact` and `carry` last looked.
    pub use_press: bool,
    pub carry_press: bool,
    /// Building material (CS06).
    pub scrap: u16,
    /// CS16. Injectors, and how far the needle is (seconds). See `solo.rs`.
    pub injector: u8,
    pub needle: f32,
    /// Pieces of chalk, strings of cans, and the tape recorder: 0 none, 1 has it, 2 records.
    pub chalk: u8,
    pub wires: u8,
    pub tape: u8,
    /// What the last match did to their voice.
    pub badge: VoiceBadge,
    /// Frost on the glass, 0..1.
    pub frost: f32,
    /// CS17. The loadout of Sector-9; rounds left of a burst; held by a bite or behind a mounted gun; bitten; and how often F went down
    /// since `redline.rs` last looked.
    pub sector: bool,
    pub burst: bool,
    pub burst_left: u8,
    pub pinned: bool,
    pub tainted: bool,
    pub taps: u8,

    pub body: RigidBodyHandle,
    pub collider: ColliderHandle,
}

impl PlayerState {
    /// Somebody at a keyboard. What the night is measured by, who the room belongs to, who has to be there to leave.
    pub fn person(&self) -> bool {
        self.connected && !self.bot
    }
    /// Running now, and not only holding the key.
    pub fn running(&self) -> bool {
        self.m.rest >= STAMINA_DELAY
    }
    pub fn alive(&self) -> bool {
        !self.downed && !self.dead
    }
    /// On a back, on a seat or in somebody's claws: something else decides where this body is.
    pub fn held(&self) -> bool {
        self.carried_by != 0 || self.vehicle != 0 || self.grabbed_by != 0 || self.locker != 0
    }
    pub fn eye(&self) -> Vector {
        let h = if !self.alive() {
            EYE_DOWNED
        } else if self.m.crouched() || self.held() {
            EYE_CROUCH
        } else {
            EYE_STAND
        };
        self.m.pos + Vector::new(0.0, h, 0.0)
    }
    pub fn center(&self) -> Vector {
        self.m.pos + Vector::new(0.0, self.m.height * 0.5, 0.0)
    }
    pub fn wants_ammo(&self) -> bool {
        WEAPONS.iter().enumerate().any(|(i, w)| self.owns(i) && w.mag > 0 && self.reserve[i] < tune::reserve(i))
    }
    /// One magazine per gun.
    pub fn restock(&mut self) {
        for (i, w) in WEAPONS.iter().enumerate().filter(|(i, _)| *i != arms::SHOTGUN || self.has_shotgun) {
            self.reserve[i] = (self.reserve[i] + w.mag).min(tune::reserve(i));
        }
    }
    pub fn refill(&mut self) {
        for (i, w) in WEAPONS.iter().enumerate() {
            let full = self.owns(i);
            self.mag[i] = if full { self.cap(i) } else { 0 };
            self.reserve[i] = match i {
                0 if self.sector => tune::get(T::RlRifleReserve) as u16,
                1 if self.sector => tune::get(T::RlPistolReserve) as u16,
                _ if full && w.mag > 0 => tune::reserve(i),
                _ => 0,
            };
        }
        self.jammed = false;
        self.shots = 0;
        self.reload_t = 0.0;
        self.clear_t = 0.0;
        self.jam_idle = 0.0;
        self.mag_t = 0.0;
    }
    pub fn snap(&self, revive_sec: f32) -> PlayerSnap {
        let m = &self.m;
        PlayerSnap {
            id: self.pid,
            name: self.name.clone(),
            char_id: self.char_id,
            slot: self.slot,
            ready: self.ready,
            connected: self.connected,
            bot: self.bot,
            slung: self.slung,
            ack: self.ack,
            p: [m.pos.x, m.pos.y, m.pos.z],
            v: [m.vel.x, m.vel.y, m.vel.z],
            yaw: m.yaw,
            pitch: m.pitch,
            height: m.height,
            grounded: m.grounded,
            crouch: m.crouched(),
            sprint: self.running(),
            aiming: self.input.ads && self.alive() && m.roll_t <= 0.0,
            roll_dir: if m.roll_t > 0.0 { m.roll_dir } else { 0 },
            roll_t: m.roll_t,
            roll_cd: m.roll_cd,
            roll_v: m.roll_v,
            stagger: m.stagger,
            hp: self.hp,
            downed: self.downed,
            dead: self.dead,
            bleedout: self.bleedout,
            revive: if self.needle > 0.0 { self.needle / INJECT_SEC } else { self.revive / revive_sec }.min(1.0),
            reviving: self.reviving,
            weapon: self.weapon as u8 + 1,
            ammo: [self.mag[self.weapon], self.reserve[self.weapon]],
            jammed: self.jammed && self.weapon == 1,
            reload_t: self.reload_t,
            clear_t: self.clear_t,
            ping_cd: self.ping_cd,
            tired: m.tired,
            rest_t: m.rest,
            injector: self.injector,
            chalk: self.chalk,
            wires: self.wires,
            tape: self.tape,
            badge: self.badge,
            frost: self.frost,
            light: self.light,
            beam: self.torch.beam,
            charge: self.torch.charge,
            fault: self.torch.fault,
            cranking: self.torch.cranking,
            voice: self.voice_level,
            mic: self.mic,
            limbs: self.limb_mask,
            fear: self.fear,
            lens: self.lens,
            mag_check: self.mag_t > 0.0,
            haunts: self.haunts,
            carried_by: self.carried_by,
            grabbed_by: self.grabbed_by,
            trip_t: self.trip_t,
            snare_t: self.snare_t,
            traps: self.traps,
            on_air: self.on_air,
            core: self.core,
            locker: self.locker,
            propped: self.propped,
            carrying: self.carrying,
            vehicle: self.vehicle,
            seat: self.seat,
            scrap: self.scrap,
            nades: self.nades,
            atts: self.atts[self.weapon],
            has_shotgun: self.has_shotgun,
            no_mic: self.no_mic,
            radio_off: self.radio_off,
            breath: self.breath,
            holding: self.holding(),
        }
    }
}

pub struct Sim {
    pub data: Arc<WorldData>,
    pub phys: PhysicsWorld,
    pub players: Vec<PlayerState>,
    pub props: Vec<RigidBodyHandle>,
    pub projectiles: Vec<Projectile>,
    pub next_projectile: u32,
    pub events: Vec<GameEvent>,
    pub noise: NoiseEventBus,
    /// Seconds of thunder left that swallow noise.
    pub mask_t: f32,
    /// How hard monsters hit: half at the start of a match, all of it later (`haunt.rs`).
    pub mercy: f32,
    /// CS19. Survivors who can be spoken to: id and feet. And who was asked by whom this tick (`npc.rs`).
    pub folk: Vec<(u32, Vector)>,
    pub asked: Vec<(u32, u32)>,
    /// How hard the storm blows, 0..1, for the drone (`storm.rs`).
    pub storm: f32,
    /// Doors something is beating on, and seconds until it is forgotten.
    pub bashed: HashMap<u32, f32>,
    /// Lamps on poles that burn right now: where, and which way.
    pub glare: Vec<(Vector, Vector)>,
    /// Lockers with somebody in them, or torn open a moment ago (seconds left).
    pub forced: HashMap<u32, f32>,
    /// Seconds a lightning flash keeps scaring people outside.
    pub flash_t: f32,
    pub drops: Vec<Drop>,
    /// Height of the water in every pool.
    pub water: f32,
    pub thrown: Vec<crate::throw::Thrown>,
    pub next_thrown: u32,
    pub trolleys: Vec<crate::rails::Trolley>,
    /// Seconds until each tunnel is shut, 0 = holds or is done.
    pub cracks: Vec<f32>,
    pub turbines: bool,
    pub lift: f32,
    /// Where each fuse core was found, by its drop id.
    pub core_homes: Vec<(u32, [f32; 2])>,
    /// What the last seconds were whose fault, and what this match has taught the monsters.
    pub causes: Vec<crate::blame::Cause>,
    pub memory: crate::memory::Memory,
    /// Whoever does the damage right now, for things that break later.
    pub hitter: u32,
    /// `MOD` bits of this match.
    pub mods: u8,
    /// Hold to bring somebody back, and whether that also works on the dead (CS14).
    pub revive_sec: f32,
    pub raise_dead: bool,
    /// This tick's bytes: `cue.rs`.
    pub cues: Vec<u8>,
    /// Where people come back, if not at the spawn points.
    pub back: Option<[f32; 2]>,
    /// What lies around to fall over.
    pub litter: Vec<crate::trip::Litter>,
    pub traps: Vec<toys::Trap>,
    pub next_trap: u32,
    pub traps_changed: bool,
    /// Counts up over the life of the room, so clients never confuse two drops.
    pub next_drop: u32,
    pub drops_changed: bool,
    pub breakables: Vec<Breakable>,
    pub structures: Vec<Structure>,
    pub carts: Vec<Cart>,
    pub next_cart: u32,
    pub next_structure: u32,
    pub structures_changed: bool,
    /// Only health changed since the last full list. That can wait a moment, see `build::step`.
    pub structures_worn: bool,
    /// Goes up whenever a structure appears or falls, so paths know they are stale.
    pub layout: u32,
    /// Campfire tier, and the scrap already given towards the next one.
    pub fire_tier: usize,
    pub fire_bank: u16,
    pub breakables_changed: bool,
    /// Interactables that are gone or fixed, and the fuses and keycards the squad carries.
    pub used: BTreeSet<u32>,
    pub used_changed: bool,
    pub bag: interact::Bag,
    /// Monsters as `enemies` left them last tick, what hit them since, and how frightening they are.
    pub targets: Vec<Target>,
    pub enemy_hits: Vec<Hit>,
    pub threats: Vec<Threat>,
    pub rng: Rng,
    pub tick: u64,
    /// CS16. What this many people are measured by (`solo::measure`), and whether the needle of this stage has been used.
    pub scaling: crate::protocol::ScalingProfile,
    pub injected: bool,
    /// Everything ordinary runs from here: where, how far, how long. Read and cleared by `enemies.rs`.
    pub repel: Option<(Vector, f32, f32)>,
    /// Nothing that hunts hurts anybody.
    pub truce: bool,
    /// How keen each of the six is, in the order of ArchetypeId. 10 = as designed.
    pub levels: [u8; ARCHETYPES],
    /// Whoever has not said a word for minutes.
    pub quietest: u32,
    pub kit: crate::tools::Kit,
    /// CS19. What the forest has heard, see `tape.rs`.
    pub tape: crate::tape::Tape,
    /// The door that something holds shut, see `uncanny.rs`.
    pub hold: crate::uncanny::Hold,
    /// The old radio, while there is one: where, playing, and how far down its tape is, 0..1.
    pub radio: Option<crate::uncanny::Wireless>,
}

/// Flares and grenades everybody starts with.
const START_NADES: [u8; 2] = [2, 1];

impl Sim {
    pub fn new(data: Arc<WorldData>) -> Self {
        let mut phys = PhysicsWorld::new();
        phys.gravity = Vector::new(0.0, -9.81, 0.0);
        phys.integration_parameters.dt = DT;
        data.build_static(&mut phys);
        let props = data.build_props(&mut phys);
        let breakables = data.build_breakables(&mut phys);
        phys.step();
        let rng = Rng::new(data.seed.wrapping_add(0x5EED));
        let mut noise = NoiseEventBus::default();
        noise.zones = data.zones.clone();
        let sea = data.sea;
        let mut sim = Sim { data, phys, players: vec![], props, projectiles: vec![], next_projectile: 1, events: vec![], noise, water: sea, thrown: vec![], next_thrown: 0, trolleys: vec![], cracks: vec![], turbines: false, lift: -1.0, core_homes: vec![], causes: vec![], memory: Default::default(), hitter: 0, mods: 0, revive_sec: REVIVE_HOLD_SEC, raise_dead: false, cues: vec![], back: None, mask_t: 0.0, mercy: 1.0, storm: 0.0, folk: vec![], asked: vec![], bashed: HashMap::new(), glare: vec![], forced: HashMap::new(), flash_t: 0.0, drops: vec![], litter: vec![], traps: vec![], next_trap: 0, traps_changed: true, next_drop: 0, drops_changed: true, breakables, structures: vec![], carts: vec![], next_cart: 1, next_structure: 0, structures_changed: true, structures_worn: false, layout: 0, fire_tier: 0, fire_bank: 0, breakables_changed: true, used: BTreeSet::new(), used_changed: true, bag: BTreeSet::new(), targets: vec![], enemy_hits: vec![], threats: vec![], rng, tick: 0, scaling: crate::pacing::scaling(3), injected: false, repel: None, truce: false, levels: [10; ARCHETYPES], tape: Default::default(), quietest: 0, kit: Default::default(), hold: Default::default(), radio: None };
        for (at, yaw) in sim.data.clone().carts.iter() {
            vehicle::spawn(&mut sim, (*at).into(), *yaw);
        }
        toys::place(&mut sim);
        crate::rails::place(&mut sim);
        sim.cracks = vec![0.0; sim.data.tunnels.len()];
        sim.turbines = sim.data.zones.iter().any(|z| z.kind == crate::protocol::ZoneKind::Turbine);
        sim
    }

    pub fn add_player(&mut self, pid: u32, auth_id: String, name: String, char_id: u8, slot: u8, pose: ([f32; 3], f32)) {
        let m = Motion::at(pose.0, pose.1);
        let g = groups(G_PLAYER, G_STATIC | G_PROP | G_PLAYER);
        let (body, collider) = self.phys.insert(
            RigidBodyBuilder::kinematic_position_based().translation(m.pos),
            ColliderBuilder::capsule_y(m.height * 0.5 - CAPSULE_RADIUS, CAPSULE_RADIUS)
                .translation(Vector::new(0.0, m.height * 0.5, 0.0))
                .collision_groups(g)
                .solver_groups(groups(G_PLAYER, Group::ALL)),
        );
        let mut p = PlayerState {
            pid,
            auth_id,
            name,
            char_id,
            slot,
            ready: false,
            connected: true,
            disconnected_tick: 0,
            bot: false,
            slung: false,
            queue: VecDeque::new(),
            budget: 0,
            starved: 0,
            input: InputFrame::default(),
            ack: 0,
            m,
            hp: MAX_HP,
            downed: false,
            dead: false,
            bleedout: 0.0,
            revive: 0.0,
            reviving: false,
            weapon: 0,
            mag: [0; 4],
            reserve: [0; 4],
            no_mic: false,
            radio_off: false,
            leak_cd: 0.0,
            listened: 0.0,
            breath: 0.0,
            gasp_t: 0.0,
            atts: [0; 4],
            has_shotgun: false,
            jammed: false,
            shots: 0,
            fire_cd: 0.0,
            reload_t: 0.0,
            clear_t: 0.0,
            jam_idle: 0.0,
            tap_t: 9.0,
            last_shot: 9.0,
            ping_cd: 0.0,
            tapped: false,
            light: false,
            torch: crate::torch::Torch::new(),
            voice_level: 0,
            mic: false,
            limb_mask: 0,
            fear: 0.0,
            lens: 0.0,
            hurt_t: 0.0,
            dread: 0.0,
            hush: 0.0,
            mag_t: 0.0,
            haunts: 0,
            carried_by: 0,
            carrying: 0,
            vehicle: 0,
            seat: 0,
            grabbed_by: 0,
            grab_cd: [0.0; 2],
            trip_t: 0.0,
            trip_cd: 0.0,
            trip_from: Vector::ZERO,
            snare_t: 0.0,
            traps: 0,
            on_air: false,
            cctv: [0; 2],
            core: 0,
            locker: 0,
            propped: 0,
            unseen: 0.0,
            found: None,
            shows: false,
            nades: START_NADES,
            throw_press: 0,
            throw_cd: 0.0,
            use_press: false,
            carry_press: false,
            injector: 0,
            needle: 0.0,
            chalk: 0,
            wires: 0,
            tape: 0,
            badge: VoiceBadge::None,
            frost: 0.0,
            sector: false,
            burst: false,
            burst_left: 0,
            pinned: false,
            tainted: false,
            taps: 0,
            scrap: 0,
            body,
            collider,
        };
        p.refill();
        self.players.push(p);
    }

    pub fn remove_player(&mut self, pid: u32) {
        if let Some(i) = self.players.iter().position(|p| p.pid == pid) {
            let p = self.players.remove(i);
            self.phys.remove_body(p.body);
        }
    }

    pub fn index(&self, pid: u32) -> Option<usize> {
        self.players.iter().position(|p| p.pid == pid)
    }

    pub fn teleport(&mut self, i: usize, pose: ([f32; 3], f32)) {
        let p = &mut self.players[i];
        p.m = Motion::at(pose.0, pose.1);
        p.queue.clear();
        let pos = p.m.pos;
        let body = p.body;
        self.phys.bodies[body].set_translation(pos, true);
        self.sync_capsule(i);
    }

    pub fn built(&mut self) {
        self.structures_changed = true;
        self.structures_worn = false;
        self.layout = self.layout.wrapping_add(1);
    }

    pub fn spawn(&self, i: usize) -> ([f32; 3], f32) {
        let slot = self.players[i].slot as usize;
        let Some([x, z]) = self.back else { return self.data.spawns[slot] };
        let a = slot as f32 / MAX_PLAYERS as f32 * std::f32::consts::TAU;
        let (x, z) = (x + a.sin() * 1.6, z + a.cos() * 1.6);
        ([x, self.data.height_at(x, z), z], a)
    }

    /// Off the crest there is nothing to be saved from.
    fn falls(&mut self) {
        for i in 0..self.players.len() {
            let p = &self.players[i];
            if p.dead || p.m.pos.y > self.data.pit {
                continue;
            }
            let pid = p.pid;
            combat::down(self, i, 0, Vector::ZERO);
            let p = &mut self.players[i];
            (p.dead, p.downed, p.bleedout, p.carrying) = (true, false, 0.0, 0);
            self.events.push(GameEvent::PlayerDied { target: pid });
        }
    }

    pub fn lay_core(&mut self, id: u32, [x, z]: [f32; 2]) {
        let pos = Vector::new(x, self.data.height_at(x, z), z);
        self.drops.push(Drop { id, pos, what: crate::director::Loot::Core, age: 0.0 });
        self.drops_changed = true;
    }

    /// Full reset at a camp spawn point (match start, bleedout respawn).
    pub fn respawn(&mut self, i: usize) {
        let pose = self.spawn(i);
        self.teleport(i, pose);
        let p = &mut self.players[i];
        p.hp = MAX_HP;
        p.downed = false;
        p.dead = false;
        (p.propped, p.unseen) = (0, 0.0);
        p.revive = 0.0;
        p.bleedout = 0.0;
        p.limb_mask = 0;
        p.fear = 0.0;
        p.lens = 0.0;
        p.hurt_t = 0.0;
        p.haunts = 0;
        p.carried_by = 0;
        p.carrying = 0;
        p.vehicle = 0;
        p.seat = 0;
        p.grabbed_by = 0;
        p.trip_t = 0.0;
        p.snare_t = 0.0;
        p.core = 0;
        p.locker = 0;
        p.nades = START_NADES;
        p.torch = crate::torch::Torch::new();
        p.refill();
    }

    /// One 30 Hz step of the playing phase, up to but excluding enemies.
    pub fn step(&mut self, dt: f32) {
        self.tick += 1;
        self.noise.expire(self.tick);
        self.mask_t = (self.mask_t - dt).max(0.0);
        for map in [&mut self.bashed, &mut self.forced] {
            map.retain(|_, t| {
                *t -= dt;
                *t > 0.0
            });
        }
        for p in &mut self.players {
            p.ping_cd = (p.ping_cd - dt).max(0.0);
        }
        self.noise.mask = if self.mask_t > 0.0 { DESIGN.storm.thunder_mask } else { 0.0 };
        voices::step(self, dt);
        for i in 0..self.players.len() {
            self.consume_inputs(i, dt);
        }
        vehicle::drive(self, dt);
        carry::step(self);
        interact::step(self);
        toys::desks(self);
        crate::story::step(self);
        crate::torch::step(self, dt);
        crate::throw::step(self, dt);
        self.falls();
        crate::trip::step(self, dt);
        combat::step_life(self, dt);
        crate::solo::step(self, dt);
        crate::steps::step(self);
        crate::tools::step(self, dt);
        for p in &self.players {
            self.phys.bodies[p.body].set_next_kinematic_translation(p.m.pos);
        }
        self.phys.step();
        vehicle::settle(self, dt);
        combat::step_projectiles(self, dt);
        fear::step(self, dt);
    }

    /// A clean world with the same people in it: props back in place, no bullets in the air.
    /// Everyone keeps their identity and connection and stands at their campfire slot.
    pub fn reset(&mut self) {
        let old = std::mem::take(&mut self.players);
        let (rng, next_drop, next_structure, layout) = (self.rng.clone(), self.next_drop, self.next_structure, self.layout);
        *self = Sim::new(self.data.clone());
        (self.rng, self.next_drop, self.next_structure, self.layout) = (rng, next_drop, next_structure, layout.wrapping_add(1));
        for p in old {
            self.add_player(p.pid, p.auth_id, p.name, p.char_id, p.slot, world::lobby_slot(p.slot));
            let n = self.players.last_mut().unwrap();
            n.connected = p.connected;
            n.bot = p.bot;
            n.disconnected_tick = p.disconnected_tick;
            n.voice_level = p.voice_level;
            n.mic = p.mic;
            (n.no_mic, n.radio_off) = (p.no_mic, p.radio_off);
        }
    }

    /// One InputFrame is one fixed step of movement, so client replay is exact. The budget
    /// (one step earned per tick, small burst allowance) makes flooding inputs useless.
    fn consume_inputs(&mut self, i: usize, dt: f32) {
        let p = &mut self.players[i];
        p.budget = (p.budget + 1).min(6);
        while p.queue.len() > 12 {
            p.queue.pop_front();
        }
        let n = if p.queue.len() > 2 { 2 } else { 1 };
        for _ in 0..n {
            let p = &mut self.players[i];
            if p.budget == 0 {
                break;
            }
            let Some(input) = p.queue.pop_front() else {
                p.starved += 1;
                if p.starved > 8 {
                    // Stalled or disconnected: keep gravity running with released keys.
                    let idle = InputFrame { seq: p.ack, yaw: p.m.yaw, pitch: p.m.pitch, crouch: p.input.crouch, flashlight: p.light, ..Default::default() };
                    self.apply_input(i, idle, dt);
                }
                break;
            };
            p.budget -= 1;
            p.starved = 0;
            self.apply_input(i, input, dt);
        }
    }

    pub fn apply_input(&mut self, i: usize, mut input: InputFrame, dt: f32) {
        let p = &mut self.players[i];
        // Nobody aims down sights while hanging from a jaw.
        input.ads &= p.grabbed_by == 0;
        // One arm round a drum.
        input.ads &= p.core == 0;
        // On the ground: low, and going nowhere. The client does the same with its own frames.
        let fallen = p.trip_t > 0.0;
        input.crouch |= fallen;
        p.ack = input.seq;
        let prev = std::mem::replace(&mut p.input, input.clone());
        if p.dead {
            return;
        }
        p.light = input.flashlight;
        p.use_press |= input.revive && !prev.revive;
        p.taps = p.taps.saturating_add((input.revive && !prev.revive) as u8);
        p.carry_press |= input.carry && !prev.carry;
        if input.throw_kind != 0 && prev.throw_kind == 0 {
            p.throw_press = input.throw_kind;
        }
        let d = characters::def(p.char_id);
        let loaded = p.carrying != 0;
        let ctx = MoveCtx { downed: p.downed, reviving: p.reviving || fallen || p.snare_t > 0.0 || p.pinned, held: p.held(), loaded, level: self.data.level_at(p.m.pos.x, p.m.pos.z), speed_mult: if loaded { CARRY_SPEED_MULT } else if p.core == DRUM_ID { if self.scaling.players == 1 { DRUM_SPEED_ALONE } else { DRUM_SPEED_MULT } } else if p.core != 0 { CORE_SPEED_MULT } else { 1.0 } * tune::get(T::MoveSpeed) * wade(self.data.depth(self.water, p.m.pos)), roll_distance: d.roll_distance, roll_cooldown: d.roll_cooldown, spend: tune::get(T::Stamina) };
        let mut m = p.m.clone();
        let mut pushes = Vec::new();
        step_motion(&self.phys, &mut m, &input, &ctx, dt, |c| pushes.push(c));
        if m.pos.y < -20.0 {
            m = Motion::at(self.spawn(i).0, m.yaw);
        }
        let resized = m.height != self.players[i].m.height;
        let vel = m.vel;
        self.players[i].m = m;
        if resized {
            self.sync_capsule(i);
        }
        self.shove_props(&pushes, vel);
        combat::step_weapon(self, i, &input, &prev, dt);
    }

    fn sync_capsule(&mut self, i: usize) {
        let p = &self.players[i];
        let c = &mut self.phys.colliders[p.collider];
        c.set_shape(SharedShape::capsule_y(p.m.height * 0.5 - CAPSULE_RADIUS, CAPSULE_RADIUS));
        c.set_translation_wrt_parent(Vector::new(0.0, p.m.height * 0.5, 0.0));
    }

    /// Walking into a crate nudges it; rolling into it sends it.
    fn shove_props(&mut self, hits: &[ColliderHandle], vel: Vector) {
        let flat = Vector::new(vel.x, 0.0, vel.z);
        let speed = flat.length();
        if speed < 0.5 {
            return;
        }
        let dir = flat / speed;
        for h in hits {
            let Some(b) = self.phys.colliders.get(*h).and_then(|c| c.parent()) else { continue };
            let body = &mut self.phys.bodies[b];
            if body.is_dynamic() {
                let want = speed * 0.45 - body.linvel().dot(dir);
                if want > 0.0 {
                    body.apply_impulse(dir * (want * body.mass() * 0.6), true);
                }
            }
        }
    }

    pub fn prop_snaps(&self, all: bool) -> Vec<PropSnap> {
        self.props
            .iter()
            .enumerate()
            .filter_map(|(i, h)| {
                let b = &self.phys.bodies[*h];
                if !all && b.is_sleeping() {
                    return None;
                }
                let (t, r, init) = (b.translation(), b.rotation(), &self.data.props[i]);
                let kind = if init.kind == PropKind::Crate { "crate" } else { "barrel" };
                Some(PropSnap { id: i as u8, kind, half: init.half, p: [t.x, t.y, t.z], q: [r.x, r.y, r.z, r.w] })
            })
            .collect()
    }
}

/// How much of their speed somebody keeps in water this deep. The client does the same.
pub fn wade(depth: f32) -> f32 {
    1.0 - WADE_SLOW * world::smoothstep(WADE_FROM, WADE_DEEP, depth)
}

pub struct MoveCtx {
    pub downed: bool,
    pub reviving: bool,
    /// On a teammate's back: they do the moving.
    pub held: bool,
    /// Somebody on their own back: no roll, no jump.
    pub loaded: bool,
    /// Standing where `WorldData::level_at` says yes.
    pub level: bool,
    pub speed_mult: f32,
    pub roll_distance: f32,
    pub roll_cooldown: f32,
    /// How fast running tires, 1 = as designed.
    pub spend: f32,
}

impl Default for MoveCtx {
    fn default() -> Self {
        MoveCtx { downed: false, reviving: false, held: false, loaded: false, level: false, speed_mult: 1.0, roll_distance: 1.0, roll_cooldown: 1.0, spend: 1.0 }
    }
}

/// Marks a collider people can climb.
pub const CLIMBABLE: u128 = 1;

pub fn controller() -> KinematicCharacterController {
    KinematicCharacterController {
        up: Vector::Y,
        offset: CharacterLength::Absolute(KCC_OFFSET),
        slide: true,
        autostep: Some(CharacterAutostep {
            max_height: CharacterLength::Absolute(STEP_HEIGHT),
            min_width: CharacterLength::Absolute(STEP_MIN_WIDTH),
            include_dynamic_bodies: false,
        }),
        max_slope_climb_angle: MAX_SLOPE_DEG.to_radians(),
        min_slope_slide_angle: MAX_SLOPE_DEG.to_radians(),
        snap_to_ground: Some(CharacterLength::Absolute(SNAP_DISTANCE)),
        ..Default::default()
    }
}

/// Teammates never block each other; only the world and props do.
fn move_filter<'a>() -> QueryFilter<'a> {
    QueryFilter::new().groups(groups(G_PLAYER, G_STATIC | G_PROP))
}

/// Can a crouched capsule at `pos` grow to standing height? Sweeps it upward.
pub fn has_headroom(phys: &PhysicsWorld, pos: Vector) -> bool {
    // Slightly thinner than the body, so walls the player touches do not count as ceilings.
    let r = CAPSULE_RADIUS - 0.03;
    let shape = Capsule::new_y(CROUCH_HEIGHT * 0.5 - CAPSULE_RADIUS, r);
    let from = Pose::from_translation(pos + Vector::new(0.0, CROUCH_HEIGHT * 0.5, 0.0));
    let rise = STAND_HEIGHT - CROUCH_HEIGHT + CAPSULE_RADIUS - r;
    let opts = ShapeCastOptions { max_time_of_impact: 1.0, stop_at_penetration: false, ..Default::default() };
    phys.query_pipeline_with_filter(move_filter()).cast_shape(&from, Vector::new(0.0, rise, 0.0), &shape, opts).is_none()
}

pub fn step_motion(phys: &PhysicsWorld, m: &mut Motion, input: &InputFrame, ctx: &MoveCtx, dt: f32, mut on_hit: impl FnMut(ColliderHandle)) {
    m.yaw = input.yaw;
    m.pitch = input.pitch;
    m.roll_cd = (m.roll_cd - dt).max(0.0);
    m.stagger = (m.stagger - dt).max(0.0);
    if ctx.held {
        run(&mut m.tired, &mut m.rest, false, ctx.spend, dt);
        return;
    }
    let (sin, cos) = m.yaw.sin_cos();

    if input.roll_dir != 0 && m.roll_t <= 0.0 && m.roll_cd <= 0.0 && m.grounded && !ctx.downed && !ctx.reviving && !ctx.loaded {
        let s = input.roll_dir as f32 * ROLL_SPEED * ctx.roll_distance;
        m.roll_dir = input.roll_dir;
        m.roll_t = ROLL_DURATION;
        m.roll_cd = ROLL_COOLDOWN * ctx.roll_cooldown;
        m.roll_v = [-cos * s, sin * s];
    }
    if ctx.downed {
        m.roll_t = 0.0;
    }
    let rolling = m.roll_t > 0.0;

    if ctx.downed || rolling || input.crouch {
        m.height = CROUCH_HEIGHT;
    } else if m.crouched() && has_headroom(phys, m.pos) {
        m.height = STAND_HEIGHT;
    }

    let wants = input.sprint && input.move_z > 0.0 && !input.ads && !ctx.downed && !ctx.reviving && !rolling && !m.crouched();
    let runs = run(&mut m.tired, &mut m.rest, wants, ctx.spend, dt);

    if rolling {
        // The last step covers only the remaining time, so distance is exactly speed * duration.
        let frac = (m.roll_t / dt).min(1.0);
        m.vel.x = m.roll_v[0] * frac;
        m.vel.z = m.roll_v[1] * frac;
        m.roll_t = (m.roll_t - dt).max(0.0);
    } else {
        let (mut wx, mut wz) = (-cos * input.move_x + sin * input.move_z, sin * input.move_x + cos * input.move_z);
        let len = wx.hypot(wz);
        if len > 1.0 {
            wx /= len;
            wz /= len;
        }
        let mut speed = if ctx.downed {
            DOWNED_SPEED
        } else if m.crouched() {
            CROUCH_SPEED
        } else if runs {
            SPRINT_SPEED
        } else {
            WALK_SPEED
        };
        if input.ads && !ctx.downed {
            speed *= ADS_SPEED_MULT;
        }
        speed *= ctx.speed_mult;
        if ctx.reviving {
            speed = 0.0;
        }
        let accel = if m.grounded && m.stagger <= 0.0 { GROUND_ACCEL } else { AIR_ACCEL };
        let (dx, dz) = (wx * speed - m.vel.x, wz * speed - m.vel.z);
        let dl = dx.hypot(dz);
        let k = if dl > accel * dt { accel * dt / dl } else { 1.0 };
        m.vel.x += dx * k;
        m.vel.z += dz * k;
    }

    if input.jump && m.grounded && !ctx.downed && !ctx.reviving && !ctx.loaded && !rolling && !m.crouched() {
        m.vel.y = JUMP_SPEED;
    }
    m.vel.y -= GRAVITY * dt;

    let shape = Capsule::new_y(m.height * 0.5 - CAPSULE_RADIUS, CAPSULE_RADIUS);
    let pose = Pose::from_translation(m.pos + Vector::new(0.0, m.height * 0.5, 0.0));
    let want = m.vel * dt;
    let on_box = QueryFilter::new().groups(groups(G_LEVEL, G_STATIC | G_PROP | G_FLOOR));
    let qp = phys.query_pipeline_with_filter(if ctx.level { on_box } else { move_filter() });
    let kcc = controller();
    let mut hits = Vec::new();
    let mut out = kcc.move_shape(dt, &qp, &shape, &pose, want, |c| hits.push(c.handle));
    let go = want.x.hypot(want.z);
    let ground = |h: &ColliderHandle| phys.colliders[*h].shape().as_heightfield().is_some() || phys.colliders[*h].collision_groups().memberships == G_FLOOR;
    if go > 1e-3 && out.translation.x.hypot(out.translation.z) < go * SNAG_RATIO && hits.iter().all(ground) {
        // Either a real obstacle or a one-tick snag on a terrain triangle edge. Retrying from
        // slightly higher clears an edge completely. A retry that is still held back met a wall or
        // a slope over the limit, and keeping its lift would ratchet players up it. Against anything but terrain
        // it hardly ever helps (9 times in 1,943) and doubles the price, so five people in a fort skip it.
        let lift = Vector::new(0.0, SNAG_LIFT, 0.0);
        let mut again = Vec::new();
        let retry = kcc.move_shape(dt, &qp, &shape, &(Pose::from_translation(lift) * pose), want, |c| again.push(c.handle));
        if retry.translation.x.hypot(retry.translation.z) >= go * SNAG_RATIO {
            out = retry;
            out.translation += lift;
            hits = again;
        }
    }
    // Walking into a watch platform is climbing it, from any side. Not with a friend on your back.
    let climb = input.move_z > 0.5 && !ctx.downed && !ctx.reviving && !ctx.loaded && !rolling && hits.iter().any(|h| {
        let c = &phys.colliders[*h];
        c.user_data == CLIMBABLE && m.pos.y < c.translation().y + c.shape().as_cuboid().map_or(0.0, |b| b.half_extents.y) - 0.05
    });
    hits.into_iter().for_each(&mut on_hit);
    m.pos += out.translation;
    m.grounded = out.grounded && m.vel.y <= 0.0;
    if m.grounded || (m.vel.y > 0.0 && out.translation.y < want.y * 0.5) {
        m.vel.y = 0.0;
    }
    if climb {
        m.vel.y = CLIMB_SPEED;
    }
}

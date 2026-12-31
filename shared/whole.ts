import type { EnemyKind, EnemySnap, EnemyState, MgSnap, OutpostSnap, PlayerSnap, PressureSnap, RedlineSnap, Snapshot, SoldierSnap, ZombieSnap, ZombieState, ZombieVariant } from './protocol';

/** The server leaves out every field that is 0, false, 'none' or all zeros. Every receiver puts them back with this. */
export const whole = (p: Partial<PlayerSnap> & Pick<PlayerSnap, 'id' | 'name' | 'p'>): PlayerSnap => ({
  char_id: 0, slot: 0, ready: false, connected: false, bot: false, slung: false, ack: 0, v: [0, 0, 0], yaw: 0, pitch: 0, height: 0, grounded: false, crouch: false, sprint: false, aiming: false,
  roll_dir: 0, roll_t: 0, roll_cd: 0, roll_v: [0, 0], stagger: 0, hp: 0, downed: false, dead: false, bleedout: 0, revive: 0, reviving: false,
  weapon: 1, ammo: [0, 0], jammed: false, reload_t: 0, clear_t: 0, light: false, beam: 0, charge: 0, fault: 'none', cranking: false, voice: 0, mic: false,
  limbs: 0, fear: 0, lens: 0, mag_check: false, haunts: 0, carried_by: 0, carrying: 0, grabbed_by: 0, trip_t: 0, snare_t: 0, traps: 0, on_air: false,
  core: 0, locker: 0, propped: 0, vehicle: 0, seat: 0, scrap: 0, nades: [0, 0], atts: 0, has_shotgun: false, no_mic: false, radio_off: false, breath: 0, holding: false, ping_cd: 0, tired: 0, rest_t: 0, injector: 0, chalk: 0, wires: 0, tape: 0, badge: 'none', frost: 0, ...p,
});

// ---------- the packed snapshot ----------
// Types only from protocol.ts: Node runs this file as it is, for scripts/verify/bot.mjs.

/** On the wire a name is its place in these lists, the order of the enums in server/src/protocol.rs. A test there compares them. */
export const ENEMY_KINDS = ['shrieker', 'lurker', 'mimic', 'crawler', 'brute', 'matriarch', 'abomination', 'confessor', 'spindle', 'seamstress', 'frame_skip', 'hollow', 'warden', 'widowmaker'] as const satisfies readonly EnemyKind[];
export const ENEMY_STATES = ['idle', 'stalk', 'chase', 'windup', 'attack', 'stagger', 'flee', 'smash', 'grab', 'recoil', 'dead'] as const satisfies readonly EnemyState[];
export const ZOMBIE_VARIANTS = ['trench_corpse', 'cave_spelunker', 'barbed_strangler', 'gas_mask_soldier', 'turned_teammate'] as const satisfies readonly ZombieVariant[];
export const ZOMBIE_STATES = ['prowling', 'sound_converging', 'enraged_sprint', 'lunge_bite', 'legless_crawl', 'ragdoll_dead'] as const satisfies readonly ZombieState[];

/** `zb`: id, variant, state, x y z in cm, yaw in 256ths of a turn from -PI, legs 0 | 1, and `of` unless it is 0. */
export type ZombieTuple = [number, number, number, number, number, number, number, number, number?];
/** `en`: id, kind, x y z in cm, yaw as above, state, state_t in hundredths, hp in thousandths, limbs, target, phase. */
export type EnemyTuple = [number, number, number, number, number, number, number, number, number, number, number, number];

const turn = (b: number) => b * Math.PI / 128 - Math.PI;
const zombie = (t: ZombieTuple): ZombieSnap => ({ id: t[0], variant: ZOMBIE_VARIANTS[t[1]], state: ZOMBIE_STATES[t[2]], p: [t[3] / 100, t[4] / 100, t[5] / 100], yaw: turn(t[6]), legs: t[7] === 1, of: t[8] ?? 0 });
const enemy = (t: EnemyTuple): EnemySnap => ({ id: t[0], kind: ENEMY_KINDS[t[1]], p: [t[2] / 100, t[3] / 100, t[4] / 100], yaw: turn(t[5]), state: ENEMY_STATES[t[6]], state_t: t[7] / 100, hp: t[8] / 1000, limbs: t[9], target: t[10], phase: t[11] });

const ZONE: PressureSnap = { pressure: 0, tremor: false, overrun: false }, MG: MgSnap = { zone: 0, operator: 0, yaw: 0, pitch: 0, heat: 0, steam: 0, firing: false };
const POST: OutpostSnap = { flood: 0, flood_cd: 0, armed: false, clay_cd: 0, med_cd: 0 }, SOLDIER: SoldierSnap = { id: 0, infected: 0, biter: 0, shove: 0, syringe: false, ammo_cd: 0, hold: 0, burst: false, laser: false };
const sector = (r: RedlineSnap): RedlineSnap => ({ ...r, zones: r.zones.map(z => ({ ...ZONE, ...z })), mgs: r.mgs.map(m => ({ ...MG, ...m })), gear: r.gear.map(g => ({ ...POST, ...g })), squad: r.squad.map(q => ({ ...SOLDIER, ...q })) });

/** What one connection has to remember between snapshots. A new one with every WorldInit. */
export class WireMemory { readonly players = new Map<number, Record<string, unknown>>(); redline: RedlineSnap | null = null; }

/**
 * Turns what the server sent into a whole Snapshot, in place:
 * `zb` and `en` become `zombies` and `enemies` (missing `en` = null, missing `zb` = undefined: keep the last list), lists left out because they
 * are empty come back as [], a player's fields left out are the ones last heard (null = back to nothing, `w` = forget what came before), and `match.redline` is there in every snapshot of a match in Sector-9.
 */
export function unpackSnapshot(raw: any, mem: WireMemory): Snapshot {
  raw.enemies = raw.en ? raw.en.map(enemy) : null; delete raw.en;
  if (raw.zb) { raw.zombies = raw.zb.map(zombie); delete raw.zb; }
  for (const k of ['projectiles', 'props', 'vehicles', 'thrown', 'npcs', 'trolleys', 'tapes']) raw[k] ??= [];
  // Left out while they have not changed.
  for (const k of ['structures', 'breakables', 'pickups', 'used', 'traps', 'hides', 'bashed', 'marks', 'wires', 'radio']) raw[k] ??= null;
  raw.players = (raw.players ?? []).map(({ w, ...news }: Record<string, unknown> & { id: number; w?: 1 }) => {
    const p: Record<string, unknown> = w ? news : { ...mem.players.get(news.id), ...news };
    for (const k in news) if (news[k] === null) delete p[k];
    mem.players.set(news.id, p); return whole(p as unknown as PlayerSnap);
  });
  const m = raw.match;
  if (raw.phase !== 'playing' || raw.mode !== 'zombies_redline') mem.redline = null;
  else if (m.redline) mem.redline = m.redline = sector(m.redline);
  else if (mem.redline) m.redline = mem.redline;
  return raw as Snapshot;
}

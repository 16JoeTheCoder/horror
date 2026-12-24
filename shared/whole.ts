import type { PlayerSnap } from './protocol';

/** The server leaves out every field that is 0, false, 'none' or all zeros. Every receiver puts them back with this. */
export const whole = (p: Partial<PlayerSnap> & Pick<PlayerSnap, 'id' | 'name' | 'p'>): PlayerSnap => ({
  char_id: 0, slot: 0, ready: false, connected: false, ack: 0, v: [0, 0, 0], yaw: 0, pitch: 0, height: 0, grounded: false, crouch: false, sprint: false, aiming: false,
  roll_dir: 0, roll_t: 0, roll_cd: 0, roll_v: [0, 0], stagger: 0, hp: 0, downed: false, dead: false, bleedout: 0, revive: 0, reviving: false,
  weapon: 1, ammo: [0, 0], jammed: false, reload_t: 0, clear_t: 0, light: false, beam: 0, charge: 0, fault: 'none', cranking: false, voice: 0, mic: false,
  limbs: 0, fear: 0, lens: 0, mag_check: false, haunts: 0, carried_by: 0, carrying: 0, grabbed_by: 0, trip_t: 0, snare_t: 0, traps: 0, on_air: false,
  core: 0, locker: 0, propped: 0, vehicle: 0, seat: 0, scrap: 0, nades: [0, 0], atts: 0, has_shotgun: false, no_mic: false, radio_off: false, breath: 0, holding: false, ping_cd: 0, tired: 0, rest_t: 0, injector: 0, chalk: 0, wires: 0, tape: 0, badge: 'none', frost: 0, ...p,
});

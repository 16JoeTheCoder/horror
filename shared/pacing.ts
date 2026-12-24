import type { BillKey, ScalingProfile } from './protocol';

/** What a squad of this size is measured by. Mirrors server/src/pacing.rs (tests/pacing.rs compares them). Clients read `match.scaling`; this is for the lobby. */
export const SCALING: readonly ScalingProfile[] = [
  { players: 1, stagger_mult: 0.6, power_drain_mult: 0.55, dual_key_window: 14, bulkhead_latch: 12, revive_time: 0, linger: [12, 18], handover_every: 0, isolation_dist: 14, crank_time: 4 },
  { players: 2, stagger_mult: 0.75, power_drain_mult: 0.65, dual_key_window: 4.5, bulkhead_latch: 0, revive_time: 2.5, linger: [12, 18], handover_every: 180, isolation_dist: 14, crank_time: 4 },
  { players: 3, stagger_mult: 1, power_drain_mult: 1, dual_key_window: 3, bulkhead_latch: 0, revive_time: 4, linger: [8, 14], handover_every: 150, isolation_dist: 18, crank_time: 6 },
];
export const scalingFor = (players: number): ScalingProfile => ({ ...SCALING[Math.min(3, Math.max(1, players)) - 1], players });

/** Seconds. */
export const SHIFT_STANDARD = 1200, SHIFT_QUICK = 600, OVERTIME_SEC = 180, HANDOVER_WARN = 15, DESK_LOCK_SEC = 10, DRILL_WARN = 60, DRILL_OPEN = 20, EXCUSE_SEC = 10;
/** The hour on the wall, 0 to 6, from what is left of the shift. */
export const hourOf = (left: number, length: number): number => Math.min(6, Math.max(0, 6 * (1 - left / Math.max(1, length))));

/** `corporate_pa`. */
export const PA_LINES: readonly string[] = [
  'Your safety is important to us. Please hold.', 'Reminder: screaming violates quiet hours.', 'Please do not feed the night staff.', 'Lost limbs can be collected at reception.',
  'You are our most valued replaceable asset.', 'Running in the corridors will be deducted.', 'If you see a colleague die, please clock them out.', 'Today is a zero accident day. Thank you for not reporting any.',
];
/** `excuse`. */
export const EXCUSES: readonly string[] = [
  'I thought that was the Hollow', 'My pistol unjammed itself', 'They stepped into my flashlight', 'Spider on their shoulder', 'Corporate budget cut', 'They looked at me funny', 'It was dark and they were loud', 'The gun was already loaded',
];
/** What the lines of the bill say. */
export const BILL: Readonly<Record<BillKey, string>> = { bullets: 'Ammo expended', doors: 'Broken doors', dropped: 'Dropped colleague', friendly_fire: 'Friendly fire incidents', props: 'Rubber duck disturbance', ambulance: 'Ambulance dispatch' };

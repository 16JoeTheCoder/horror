// Pure data: 5 squad slots + perks, shared by client and Colyseus server. Multipliers are applied to base stats.
export type SkinId = 'mallcop' | 'nightshift' | 'ranger' | 'chef' | 'exec' | 'courier';

export interface CharacterPerks {
  flashlightRange?: number;      // x base flashlight range
  flashlightBattery?: number;    // x base battery capacity
  recoilKick?: number;           // x base recoil impulse (lower = less kick)
  jamClearSpeed?: number;        // x AR jam-clear (jam_panic) speed
  sprintStamina?: number;        // x base sprint stamina
  noiseRadiusFootstep?: number;  // x footstep + crouch noise radius
  noiseRadiusWalk?: number;      // x walk noise radius
  reviveSpeed?: number;          // x revive_kneel progress rate
  meleeSwingSpeed?: number;      // x melee_swing playback / cooldown rate
  meleeKnockback?: number;       // x melee knockback impulse
  bleedoutResistance?: number;   // x time before a downed player bleeds out
  rollDistance?: number;         // x roll travel distance
  rollCooldown?: number;         // x roll cooldown (lower = faster)
}

export interface CharacterDef {
  id: SkinId;
  slot: 0 | 1 | 2 | 3 | 4 | 5;
  displayName: string;
  role: string;
  /** The courier wears the night-shift model in other colours (Characters.ts). */
  skin: `skins/${SkinId}.glb`;
  perks: CharacterPerks;
  perkText: string;
}

export const CHARACTERS: Readonly<Record<SkinId, CharacterDef>> = {
  mallcop: {
    id: 'mallcop', slot: 0, displayName: 'Tactical Paul', role: 'Mall cop', skin: 'skins/mallcop.glb',
    perks: { flashlightRange: 1.20, flashlightBattery: 1.20, recoilKick: 0.85 },
    perkText: '+20% flashlight range and battery, -15% recoil kick',
  },
  nightshift: {
    id: 'nightshift', slot: 1, displayName: 'Kyle', role: 'Night-shift crew', skin: 'skins/nightshift.glb',
    perks: { jamClearSpeed: 1.35, sprintStamina: 1.10 },
    perkText: '+35% AR jam-clear speed (muscle memory from broken slushie machines), +10% sprint stamina',
  },
  ranger: {
    id: 'ranger', slot: 2, displayName: 'Toby', role: 'Park ranger', skin: 'skins/ranger.glb',
    perks: { noiseRadiusFootstep: 0.75, reviveSpeed: 1.25 },
    perkText: '-25% footstep and crouch noise radius, +25% revive speed',
  },
  chef: {
    id: 'chef', slot: 3, displayName: 'Marco', role: 'Line chef', skin: 'skins/chef.glb',
    perks: { meleeSwingSpeed: 1.30, meleeKnockback: 1.30, bleedoutResistance: 1.15 },
    perkText: '+30% melee pipe swing speed and knockback, +15% bleedout resistance',
  },
  exec: {
    id: 'exec', slot: 4, displayName: 'Chad', role: 'Executive', skin: 'skins/exec.glb',
    perks: { rollDistance: 1.20, rollCooldown: 1 / 1.20, noiseRadiusWalk: 1.15 },
    perkText: '+20% roll distance and faster roll cooldown, but squeaky dress shoes: +15% walk noise',
  },
  courier: {
    id: 'courier', slot: 5, displayName: 'Dee', role: 'Parcel courier', skin: 'skins/nightshift.glb',
    perks: { jamClearSpeed: 1.15, reviveSpeed: 1.10, sprintStamina: 1.10 },
    perkText: '+15% jam clearing, +10% revive speed and sprint stamina',
  },
};

export const SQUAD_ORDER: readonly SkinId[] = ['mallcop', 'nightshift', 'ranger', 'chef', 'exec', 'courier'];

/** Multiplier for a perk key, 1 when the character has no such perk. */
export function perk(id: SkinId, key: keyof CharacterPerks): number {
  return CHARACTERS[id].perks[key] ?? 1;
}

/** By `PlayerSnap.slot`: the same colour on the M map, the spectator bar and the rim of light around a teammate. Cyan, amber, emerald, coral, violet, ice. */
export const SQUAD_COLORS = [0x35d6ee, 0xffb02e, 0x2ed47a, 0xff6f61, 0xa678ff, 0xe8f3ff] as const;

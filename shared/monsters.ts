import type { ArchetypeId } from './protocol';
import design from './game_design.json';

/** The six haunters of CS15 and the one that stays in the woods (CS19). The server reads the same numbers (design.rs). They do not die: shot often enough they scream and are gone for a while. */
export interface ArchetypeDef {
  height_m: number;
  /** One body shot of the rifle is 1. */
  stagger_threshold: number; body_dmg_mult: number; head_dmg_mult: number;
  banish_sec: [number, number]; recoil_sec: number;
  /** Further than this the naked eye hardly sees it; a camera does. */
  cctv_only_past_m: number | null;
  /** Only on maps with trees. */
  woods: boolean;
}
export const ARCHETYPE_IDS = ['confessor', 'spindle', 'seamstress', 'frame_skip', 'hollow', 'warden', 'widowmaker'] as const satisfies readonly ArchetypeId[];
export const ARCHETYPES = design.archetypes as unknown as Record<ArchetypeId, ArchetypeDef>;
export const isArchetype = (k: string): k is ArchetypeId => k in ARCHETYPES;

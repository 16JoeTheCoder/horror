// The six things a squad can build, as game_design.json has them. The server reads the same table.
import design from '../../../shared/game_design.json';
import type { BuildKind, Vec3 } from '../../../shared/protocol';

/** half = half width, half height, half depth. */
export interface BuildDef { name: string; cost: number; hp: number; half: Vec3; solid: boolean; dps: number }
export const DEFS = design.buildables as unknown as Readonly<Record<BuildKind, BuildDef>>;
/** In the order of the keys 1 to 6. */
export const KINDS: readonly BuildKind[] = ['barricade', 'spikes', 'platform', 'floodlight', 'bench', 'boards'];

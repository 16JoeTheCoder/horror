// Three layers into one sting. Lane 1 owns this file; the names and types below are fixed.
import type { ArchetypeId } from '../../../../shared/protocol';
import type { Sfx } from '../Sfx';

export interface ScareAudit { peakDbfs: number; rmsDbfs: number; /** Share of the energy between 40 and 80 Hz, 0..1. */ subBassEnergy: number; /** Longest stretch before the peak under -40 dBFS. */ silenceTroughMs: number }
/** Plays the sting of `id` now, in the ear and not in the world. */
export function playSting(_sfx: Sfx, _id: ArchetypeId, _seed: number, _clip: AudioBuffer | null): void {}
/** The same sting through the same chain, rendered offline and measured. */
export async function auditScareAudio(_id: ArchetypeId): Promise<ScareAudit> { return { peakDbfs: 0, rmsDbfs: 0, subBassEnergy: 0, silenceTroughMs: 0 }; }

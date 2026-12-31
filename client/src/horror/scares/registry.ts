// Wired once by MAIN (CS15 phase 0). Lanes fill in <id>.ts and leave this file alone.
import type { ArchetypeId } from '../../../../shared/protocol';
import type { ScareScript } from '../types';
import { scare as confessor } from './confessor';
import { scare as spindle } from './spindle';
import { scare as seamstress } from './seamstress';
import { scare as frameSkip } from './frame_skip';
import { scare as hollow } from './hollow';
import { scare as warden } from './warden';
import { scare as widowmaker } from './widowmaker';

export const SCARES: Record<ArchetypeId, ScareScript> = { confessor, spindle, seamstress, frame_skip: frameSkip, hollow, warden, widowmaker };

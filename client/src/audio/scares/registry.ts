// Wired once by MAIN (CS15 phase 0). Lanes fill in <id>.ts and leave this file alone.
import type { ArchetypeId } from '../../../../shared/protocol';
import type { ArchetypeVoice } from '../../horror/types';
import { voice as confessor } from './confessor';
import { voice as spindle } from './spindle';
import { voice as seamstress } from './seamstress';
import { voice as frameSkip } from './frame_skip';
import { voice as hollow } from './hollow';
import { voice as warden } from './warden';
import { voice as widowmaker } from './widowmaker';

export const VOICES: Record<ArchetypeId, ArchetypeVoice> = { confessor, spindle, seamstress, frame_skip: frameSkip, hollow, warden, widowmaker };

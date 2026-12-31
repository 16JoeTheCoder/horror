// Wired once by MAIN (CS15 phase 0). Lanes fill in <id>/index.ts and leave this file alone.
import type { ArchetypeId } from '../../../../shared/protocol';
import type { ArchetypeModel } from '../../horror/types';
import { load as confessor } from './confessor';
import { load as spindle } from './spindle';
import { load as seamstress } from './seamstress';
import { load as frameSkip } from './frame_skip';
import { load as hollow } from './hollow';
import { load as warden } from './warden';
import { load as widowmaker } from './widowmaker';

export const MODELS: Record<ArchetypeId, () => Promise<ArchetypeModel>> = { confessor, spindle, seamstress, frame_skip: frameSkip, hollow, warden, widowmaker };

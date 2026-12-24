// Wired once by MAIN (CS16 phase 0). A lane fills in the files and leaves this one alone.
import type { Make } from './types';
import { make as lensBreath } from './lens_breath';
import { make as doorHold } from './door_hold';
import { make as windowCarry } from './window_carry';
import { make as safeRadio } from './safe_radio';
import { make as injector } from './injector';

export const EVENTS: Record<string, Make> = { lensBreath, doorHold, windowCarry, safeRadio, injector };

// Wired once by MAIN (CS16 phase 0). A lane fills in the files and leaves this one alone.
import type { Make } from '../../horror/events/types';
import { make as phantoms } from './phantoms';
import { make as safeRadio } from './safe_radio';
import { make as company } from './company';
import { make as props } from './props';
import { make as jude } from './jude';
import { make as panting } from './panting';

export const SOUNDS: Record<string, Make> = { phantoms, safeRadio, company, props, jude, panting };

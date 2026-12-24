// Wired once by MAIN (CS16 phase 0). A lane fills in the files and leaves this one alone.
import type { Make } from '../horror/events/types';
import { make as customNight } from './custom_night';
import { make as postMatchBill } from './post_match_bill';
import { make as excuseModal } from './excuse_modal';
import { make as overtime } from './overtime';
import { make as stamina } from './stamina';
import { make as pager } from './pager';
import { make as corporate } from './corporate';

export const SCREENS: Record<string, Make> = { customNight, postMatchBill, excuseModal, overtime, stamina, pager, corporate };

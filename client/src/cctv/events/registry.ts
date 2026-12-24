// Wired once by MAIN (CS16 phase 0). A lane fills in the files and leaves this one alone.
import type { Make } from '../../horror/events/types';
import { make as clock } from './clock';
import { make as handover } from './handover';
import { make as guard } from './guard';
import { make as intercom } from './intercom';
import { make as lift } from './lift';
import { make as drill } from './drill';

export const SHIFT: Record<string, Make> = { clock, handover, guard, intercom, lift, drill };

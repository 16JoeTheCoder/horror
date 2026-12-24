// Wired once by MAIN (CS16 phase 0). A lane fills in the files and leaves this one alone.
import type { Make } from '../../horror/events/types';
import { make as toys } from './toys';
import { make as redButton } from './red_button';
import { make as chalk } from './chalk';
import { make as tripwire } from './tripwire';
import { make as recorder } from './recorder';

export const PROPS: Record<string, Make> = { toys, redButton, chalk, tripwire, recorder };

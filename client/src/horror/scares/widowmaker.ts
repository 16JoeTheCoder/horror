// Placeholder of the contracts commit: lane 2c puts the Widowmaker here.
import type { ScareScript } from '../types';
import { scare as warden } from './warden';

export const scare: ScareScript = { ...warden, id: 'widowmaker' };

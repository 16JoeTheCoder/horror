import type { ArchetypeVoice } from '../../horror/types';

/** Stub of phase 0: its lane replaces it. */
export const voice: ArchetypeVoice = {
  sting(s, bus) { s.tone(bus.sub, 'sine', 90, 45, 0.5, 0.8); },
  tell() { return 4; },
  pain(s, dst) { s.burst(dst, 'bandpass', 1400, 700, 1.2, 0.5, 2); return 1.3; },
};

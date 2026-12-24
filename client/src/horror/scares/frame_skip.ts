import type { ScareScript } from '../types';

/** Stub of phase 0: its lane replaces it. */
export const scare: ScareScript = { id: 'frame_skip', ms: 820, build(model) { const root = model.close(); return { root, at() { root.position.set(0, 0, -0.9); } }; } };

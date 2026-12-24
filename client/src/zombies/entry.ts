// The one door into Sector-9 (CS17). App.ts knows these three and nothing behind them. Everything else is the business of this folder.
import type { Feature, Stage } from '../horror/events/types';

export type RedlineAction = 'spawn_variants' | 'trigger_bite' | 'trigger_gore_demo' | 'set_infected' | 'mount_mg' | 'trigger_overrun';
declare global { interface Window { __qaRedline?: (action: RedlineAction, arg?: number) => void } }

/** Once, when the game starts. The hooks of `Feature` other than `update` and `clear` are called as in `horror/events/types.ts`. */
export function initRedlineClient(stage: Stage): Omit<Feature, 'update' | 'clear'> {
  void stage; return {};
}
/** Every frame of a match, whatever the mode. */
export function updateRedlineClient(dt: number): void { void dt; }
/** The match is over or another world comes: nothing left in the scene, on the screen or in the air. */
export function disposeRedlineClient(): void { /* nothing yet */ }

import { BLEEDOUT_SEC } from '../../../shared/protocol';

/** What the owner turned on the server's /admin page and the client has to reckon with. `Net` keeps it current. */
export const tuned = { speed: 1, stamina: 1, /** The only one here (CS16): a drum leaves a hand free. */ alone: false, bleedout: BLEEDOUT_SEC as number, intervals: [] as number[],
  /** Sector-9 (CS17). pinned: held by a bite or behind a mounted gun. arc: the way that gun looks, null = not at one. reload: of the rifle. */
  sector: { on: false, pinned: false, burst: false, arc: null as number | null, rest: 0.28, reload: 2.1 } };

import { BLEEDOUT_SEC } from '../../../shared/protocol';

/** What the owner turned on the server's /admin page and the client has to reckon with. `Net` keeps it current. */
export const tuned = { speed: 1, stamina: 1, /** The only one here (CS16): a drum leaves a hand free. */ alone: false, bleedout: BLEEDOUT_SEC as number, intervals: [] as number[] };

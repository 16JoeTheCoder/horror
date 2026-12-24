// What lies on the glass of the recorder besides rain and blood. Whoever has something to put there writes it here, BodycamPass draws it:
// no second full-screen pass, and nobody has to hand it through App.ts.
export const glass = {
  /** Frost, 0 clear .. 1 shut, from the edge inwards; and how plainly something stands behind it. */
  frost: 0, shape: 0,
  /** The hand over the frost: 0 it touches the glass .. 1 it has left it. Below 0 there is no hand. */
  wipe: -1,
  /** Water that is left where the frost was, 0..1. */
  wet: 0,
  /** The last quarter of the breath: the edge closes a little with every gasp. */
  spent: 0,
  /** White light from everywhere, 0..1. */
  flood: 0,
};

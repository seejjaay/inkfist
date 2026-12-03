// Shared between phones, display and (by convention) the server.
// Input is a 9-bit bitmask of held buttons; phones send it only when it changes.

export const BTN = {
  UP: 1,
  DOWN: 2,
  LEFT: 4,
  RIGHT: 8,
  P: 16, // punch
  K: 32, // kick
  B: 64, // block
  S: 128, // special
  H: 256, // heal (input is no longer a single byte)
};

export const SLOTS = ['p1', 'p2'];

// Message types (field `t`)
// pad -> server -> display : { t: 'pad', slot, msg: { t: 'in', b } }
// server -> display        : { t: 'room', room } | { t: 'join', slot } | { t: 'leave', slot }
// display -> server -> pad : { t: 'to', slot: 'p1' | 'p2' | 'all', msg }
// server -> pad            : { t: 'slot', slot } | { t: 'full' } | { t: 'display', up } | { t: 'noroom' }
// display -> pad (msg)     : { t: 'hp', hp, max } | { t: 'buzz', ms } | { t: 'status', text }

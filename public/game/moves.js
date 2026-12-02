// Move plumbing shared by every character. The data itself lives in characters.js.
//
// A move is a list of keyframed poses plus zero or more hits (multi-hit moves have several)
// or a projectile spawn. Frame numbers are 60 Hz sim frames counted from the move's first frame.
// A hitbox is a padded box around a limb segment of the *drawn* skeleton, so what you see is what hits.
//
// Levels (Tekken-style, but with a Block button):
//   high  -> blocked standing, whiffs on a crouching target
//   mid   -> blocked standing only (crouch-block loses to it)
//   low   -> blocked crouching only (standing block loses to it)
//   throw -> unblockable, but needs a grounded target

import { lerpPose } from './stick.js';

const HIT_FIELDS = ['startup', 'active', 'damage', 'level', 'hitstun', 'blockstun', 'pushHit', 'pushBlock', 'hitstop', 'hit', 'launch', 'grab', 'heavy'];

/**
 * Normalise a raw move. Single-hit moves list their hit fields at the top level; multi-hit moves
 * give a `hits` array; projectile moves give `spawn` and no hits (and an explicit `total`).
 */
export function defineMove(name, raw) {
  let hits = raw.hits;
  if (!hits) {
    hits = raw.hit ? [Object.fromEntries(HIT_FIELDS.filter((k) => k in raw).map((k) => [k, raw[k]]))] : [];
  }
  const last = hits[hits.length - 1];
  const total = raw.total ?? last.startup + last.active + (raw.recovery ?? 0);
  return {
    ...raw,
    name,
    hits,
    total,
    // first-hit conveniences (frame data tables, tests)
    startup: hits[0]?.startup,
    active: hits[0]?.active,
    damage: hits[0]?.damage,
    level: hits[0]?.level,
  };
}

export function poseAt(move, f) {
  const k = move.keys;
  if (f <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (f <= k[i][0]) {
      const [f0, p0] = k[i - 1];
      const [f1, p1] = k[i];
      return lerpPose(p0, p1, (f - f0) / (f1 - f0));
    }
  }
  return k[k.length - 1][1];
}

/**
 * Which move does this press trigger? Input keys on a character's `inputs` table:
 *   P K S            standing           dP dK dS   holding down
 *   fP fK fS         holding forward    aP aK      in the air
 * bit values mirror BTN in shared/protocol.js: P=16, K=32, S=128.
 */
export function pickMove(char, bit, { air, crouching, fwd }) {
  const key = bit === 16 ? 'P' : bit === 32 ? 'K' : bit === 128 ? 'S' : null;
  if (!key) return null;
  const inp = char.inputs;
  if (air) return inp['a' + key] ?? null;
  if (crouching) return inp['d' + key] ?? null;
  if (fwd && inp['f' + key]) return inp['f' + key];
  return inp[key] ?? null;
}

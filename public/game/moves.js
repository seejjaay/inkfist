// Move data. Frame numbers are 60 Hz sim frames counted from the frame the move starts.
// A hitbox is a padded box around a limb segment of the *drawn* skeleton, so what you see is what hits.
//
// Levels (Tekken-style, but with a Block button):
//   high -> blocked standing, whiffs on a crouching target
//   mid  -> blocked standing only (crouch-block loses to it)
//   low  -> blocked crouching only (standing block loses to it)

import { pose, lerpPose } from './stick.js';

const idle = pose('idle');
const crouch = pose('crouch');
const jump = pose('jump');

const raw = {
  jab: {
    startup: 5, active: 3, recovery: 9,
    damage: 6, level: 'high', hitstun: 15, blockstun: 8, pushHit: 2.5, pushBlock: 4.5, hitstop: 4,
    hit: { seg: ['elbowF', 'handF'], pad: 11 },
    keys: [
      [0, pose(idle, { aF: [0.4, 2.4] })],
      [4, pose(idle, { aF: [1.55, 0.05], lean: 0.22 })],
      [8, pose(idle, { aF: [1.55, 0.05], lean: 0.22 })],
      [17, idle],
    ],
  },
  kick: {
    startup: 9, active: 4, recovery: 14,
    damage: 10, level: 'mid', hitstun: 19, blockstun: 10, pushHit: 5, pushBlock: 6.5, hitstop: 5,
    hit: { seg: ['kneeF', 'footF'], pad: 13 },
    advance: { from: 4, to: 9, speed: 1.6 },
    keys: [
      [0, idle],
      [4, pose(idle, { lF: [0.9, 2.0], lean: -0.1 })],
      [8, pose(idle, { lF: [1.5, 0.05], lean: -0.3, aF: [0.2, 2.4] })],
      [13, pose(idle, { lF: [1.5, 0.05], lean: -0.3, aF: [0.2, 2.4] })],
      [27, idle],
    ],
  },
  crouchJab: {
    crouch: true,
    startup: 6, active: 3, recovery: 8,
    damage: 5, level: 'mid', hitstun: 13, blockstun: 7, pushHit: 2, pushBlock: 4, hitstop: 4,
    hit: { seg: ['elbowF', 'handF'], pad: 11 },
    keys: [
      [0, crouch],
      [5, pose(crouch, { aF: [1.5, 0.05], lean: 0.6 })],
      [9, pose(crouch, { aF: [1.5, 0.05], lean: 0.6 })],
      [17, crouch],
    ],
  },
  sweep: {
    crouch: true,
    startup: 12, active: 4, recovery: 20,
    damage: 9, level: 'low', hitstun: 20, blockstun: 11, pushHit: 3, pushBlock: 7, hitstop: 5,
    launch: { vy: 7, kx: 3.2 }, // knockdown pop
    hit: { seg: ['kneeF', 'footF'], pad: 12 },
    keys: [
      [0, crouch],
      [8, pose(crouch, { lF: [0.6, 1.5], lean: 0.6 })],
      [11, pose(crouch, { lF: [1.2, -0.1], lean: 0.75 })],
      [15, pose(crouch, { lF: [1.2, -0.1], lean: 0.75 })],
      [36, crouch],
    ],
  },
  jumpKick: {
    air: true,
    startup: 4, active: 16, recovery: 8,
    damage: 9, level: 'mid', hitstun: 17, blockstun: 9, pushHit: 4, pushBlock: 5, hitstop: 4,
    hit: { seg: ['kneeF', 'footF'], pad: 13 },
    keys: [
      [0, jump],
      [4, pose(jump, { lF: [1.45, 0.1], lean: -0.15 })],
      [28, pose(jump, { lF: [1.45, 0.1], lean: -0.15 })],
    ],
  },
  special: {
    startup: 22, active: 4, recovery: 26,
    damage: 18, level: 'mid', hitstun: 30, blockstun: 14, pushHit: 4, pushBlock: 8, hitstop: 9, heavy: true,
    launch: { vy: 14, kx: 4 },
    hit: { seg: ['elbowF', 'handF'], pad: 15 },
    advance: { from: 10, to: 22, speed: 5 },
    keys: [
      [0, idle],
      [10, pose(crouch, { aF: [-0.6, 0.3], lean: 0.5 })],
      [21, pose(crouch, { aF: [-0.6, 0.3], lean: 0.5 })],
      [22, pose(idle, { aF: [2.5, 0.1], lean: 0.1, lF: [0.8, 0.3], lB: [-0.5, 0.2] })],
      [26, pose(idle, { aF: [2.5, 0.1], lean: 0.1, lF: [0.8, 0.3], lB: [-0.5, 0.2] })],
      [52, idle],
    ],
  },
};

export const MOVES = {};
for (const [name, m] of Object.entries(raw)) {
  MOVES[name] = { name, ...m, total: m.startup + m.active + m.recovery };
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

/** Map a pressed attack button + stance to a move name (or null). */
export function pickMove(bit, { air, crouching }) {
  // bit values mirror BTN in shared/protocol.js: P=16, K=32, S=128
  const isP = bit === 16, isK = bit === 32, isS = bit === 128;
  if (air) return isP || isK ? 'jumpKick' : null;
  if (isS) return 'special';
  if (crouching) return isP ? 'crouchJab' : isK ? 'sweep' : null;
  return isP ? 'jab' : isK ? 'kick' : null;
}

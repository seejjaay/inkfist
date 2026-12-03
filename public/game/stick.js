// Stick skeleton + poses. Pure math, shared by the sim (hitboxes) and renderer,
// so a drawn fist and its hitbox are always in the same place.
//
// Angles (radians) are world-relative, measured from straight down, positive = toward
// the fighter's facing. Elbow/knee values are relative to the parent segment:
// forearm = shoulder + elbow, shin = hip - knee.

export const BONES = {
  TORSO: 58,
  HEAD_R: 14,
  UPPER_ARM: 32,
  FOREARM: 30,
  THIGH: 44,
  SHIN: 44,
};

const P = (lean, aF, aB, lF, lB) => ({ lean, aF, aB, lF, lB });

export const POSES = {
  idle: P(0.12, [0.7, 2.0], [0.35, 2.3], [0.32, 0.35], [-0.28, 0.15]),
  block: P(-0.08, [1.25, 1.95], [0.95, 2.15], [0.3, 0.4], [-0.32, 0.2]),
  crouch: P(0.55, [1.0, 1.8], [0.6, 2.1], [1.25, 2.1], [0.4, 1.9]),
  heal: P(-0.04, [0.55, 2.15], [0.4, 2.3], [0.16, 0.15], [-0.16, 0.12]), // upright, palms together at the chest
  crouchBlock: P(0.45, [1.45, 1.6], [1.15, 1.8], [1.25, 2.1], [0.4, 1.9]),
  jump: P(0.05, [0.9, 1.8], [0.5, 1.9], [0.9, 1.9], [0.35, 1.6]),
  land: P(0.35, [0.9, 1.6], [0.5, 1.8], [0.9, 1.4], [-0.1, 1.0]),
  hitstun: P(-0.4, [0.35, 0.6], [-0.25, 0.7], [0.15, 0.25], [-0.4, 0.35]),
  hitstunLow: P(0.5, [0.6, 0.4], [0.2, 0.5], [0.9, 1.6], [0.1, 1.3]),
  airhit: P(-1.0, [-0.6, 0.4], [-1.1, 0.3], [0.9, 0.5], [0.6, 0.9]),
  down: P(-1.57, [-1.0, -0.4], [-1.9, 0.2], [1.45, 0.35], [1.6, 0.1]),
  ko: P(-1.57, [-0.6, 0.6], [-2.2, 0.1], [1.35, 0.6], [1.62, 0.05]),
  victory: P(0.0, [2.9, 0.15], [0.2, 2.4], [0.25, 0.1], [-0.25, 0.1]),
};

const clone = (p) => ({ lean: p.lean, aF: [...p.aF], aB: [...p.aB], lF: [...p.lF], lB: [...p.lB] });

/** Build a pose from a base with partial overrides. */
export function pose(base, over = {}) {
  const p = clone(typeof base === 'string' ? POSES[base] : base);
  for (const k of Object.keys(over)) p[k] = Array.isArray(over[k]) ? [...over[k]] : over[k];
  return p;
}

const lerp = (a, b, t) => a + (b - a) * t;

export function lerpPose(a, b, t) {
  return {
    lean: lerp(a.lean, b.lean, t),
    aF: [lerp(a.aF[0], b.aF[0], t), lerp(a.aF[1], b.aF[1], t)],
    aB: [lerp(a.aB[0], b.aB[0], t), lerp(a.aB[1], b.aB[1], t)],
    lF: [lerp(a.lF[0], b.lF[0], t), lerp(a.lF[1], b.lF[1], t)],
    lB: [lerp(a.lB[0], b.lB[0], t), lerp(a.lB[1], b.lB[1], t)],
  };
}

/**
 * Forward kinematics. Returns joint positions in world space (y up).
 * The figure is planted so its lowest point sits at (x, y) — feet when standing,
 * back when lying — so poses never need a hand-tuned hip height.
 */
export function solve(p, x, y, facing, look = {}) {
  // look.scale resizes the whole figure, look.legScale only the legs (tall, long-legged fighters)
  const s = look.scale ?? 1;
  const ls = look.legScale ?? 1;
  const TORSO = BONES.TORSO * s;
  const HEAD_R = BONES.HEAD_R * s;
  const UPPER_ARM = BONES.UPPER_ARM * s;
  const FOREARM = BONES.FOREARM * s;
  const THIGH = BONES.THIGH * s * ls;
  const SHIN = BONES.SHIN * s * ls;
  const dir = (a, len) => ({ x: Math.sin(a) * facing * len, y: -Math.cos(a) * len });
  const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });

  const hip = { x: 0, y: 0 };
  const up = { x: Math.sin(p.lean) * facing, y: Math.cos(p.lean) };
  const neck = { x: up.x * TORSO, y: up.y * TORSO };
  const head = { x: neck.x + up.x * (HEAD_R + 3), y: neck.y + up.y * (HEAD_R + 3) };

  const elbowF = add(neck, dir(p.aF[0], UPPER_ARM));
  const handF = add(elbowF, dir(p.aF[0] + p.aF[1], FOREARM));
  const elbowB = add(neck, dir(p.aB[0], UPPER_ARM));
  const handB = add(elbowB, dir(p.aB[0] + p.aB[1], FOREARM));
  const kneeF = add(hip, dir(p.lF[0], THIGH));
  const footF = add(kneeF, dir(p.lF[0] - p.lF[1], SHIN));
  const kneeB = add(hip, dir(p.lB[0], THIGH));
  const footB = add(kneeB, dir(p.lB[0] - p.lB[1], SHIN));

  const j = { hip, neck, head, elbowF, handF, elbowB, handB, kneeF, footF, kneeB, footB };
  let minY = head.y - HEAD_R;
  for (const k in j) if (k !== 'head' && j[k].y < minY) minY = j[k].y;
  for (const k in j) {
    j[k] = { x: j[k].x + x, y: j[k].y - minY + y };
  }
  return j;
}

/** Axis-aligned box around a limb segment, padded. */
export function segmentBox(a, b, pad) {
  const x0 = Math.min(a.x, b.x) - pad;
  const y0 = Math.min(a.y, b.y) - pad;
  return { x: x0, y: y0, w: Math.abs(a.x - b.x) + pad * 2, h: Math.abs(a.y - b.y) + pad * 2 };
}

/** Body box (head, torso, legs; arms excluded so guards don't make you bigger). */
export function bodyBox(j, halfWidth, headR = BONES.HEAD_R) {
  const top = j.head.y + headR;
  const bottom = Math.min(j.footF.y, j.footB.y, j.hip.y, j.kneeF.y, j.kneeB.y, j.head.y - headR);
  const xs = [j.hip.x, j.neck.x, j.head.x];
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const span = Math.max(...xs) - Math.min(...xs);
  const hw = Math.max(halfWidth, span / 2 + 12);
  return { x: cx - hw, y: bottom, w: hw * 2, h: top - bottom };
}

// One fighter: state machine + physics. Pure logic, no DOM, so it runs under `node --test`.
// World space: x across the stage, y up from the floor, 60 updates per second.

import { BTN } from '../shared/protocol.js';
import { MOVES, pickMove, poseAt } from './moves.js';
import { POSES, pose, lerpPose, solve, segmentBox, bodyBox } from './stick.js';

export const CFG = {
  GRAVITY: 0.85,
  JUMP_V: 17,
  JUMP_VX: 4.6,
  WALK_F: 4.2,
  WALK_B: 3.4,
  STAGE_HALF: 520,
  PUSH_W: 26, // half-width of the pushbox
  HP: 100,
  BUFFER: 5, // frames an attack press is remembered
  DOWN_FRAMES: 42,
  GETUP_INV: 12,
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Fighter {
  constructor(slot) {
    this.slot = slot;
    this.reset(0, 1);
  }

  reset(x, facing) {
    Object.assign(this, {
      x, y: 0, vx: 0, vy: 0, kx: 0, facing,
      hp: CFG.HP,
      state: 'ground', // ground | air | attack | hitstun | blockstun | launched | down | ko
      f: 0, stun: 0, move: null, hitDone: false,
      crouching: false, blocking: false, walking: false, lowHit: false,
      landLag: 0, airUsed: false, inv: 0, downT: 0,
      prev: 0, buf: [], hitsTaken: 0, walkPhase: 0, t: 0, victory: false,
    });
    this.pose = pose('idle');
    this.refresh(true);
  }

  get invulnerable() {
    return this.inv > 0 || this.state === 'launched' || this.state === 'down' || this.state === 'ko';
  }

  /** Active attack hitbox this frame, or null. */
  get hitbox() {
    if (this.state !== 'attack' || this.hitDone) return null;
    const m = this.move;
    if (this.f < m.startup || this.f >= m.startup + m.active) return null;
    return segmentBox(this.joints[m.hit.seg[0]], this.joints[m.hit.seg[1]], m.hit.pad);
  }

  face(opp) {
    if (Math.abs(opp.x - this.x) > 1) this.facing = opp.x >= this.x ? 1 : -1;
  }

  takeAttack(air) {
    if (!this.buf.length) return null;
    let bit = 0;
    for (const b of [BTN.S, BTN.K, BTN.P]) {
      if (this.buf.some((e) => e.bit === b)) { bit = b; break; }
    }
    const name = pickMove(bit, { air, crouching: this.crouching });
    if (name) this.buf = [];
    return name;
  }

  startMove(name) {
    const m = MOVES[name];
    this.state = 'attack';
    this.move = m;
    this.f = 0;
    this.hitDone = false;
    this.crouching = !!m.crouch;
    this.blocking = false;
    if (m.air) this.airUsed = true;
  }

  airPhysics(lag) {
    this.vy -= CFG.GRAVITY;
    this.y += this.vy;
    this.x += this.vx;
    if (this.y <= 0 && this.vy < 0) {
      this.y = 0; this.vy = 0; this.vx = 0;
      this.state = 'ground';
      this.move = null;
      this.landLag = lag;
      return true;
    }
    return false;
  }

  /** Advance one frame. `frozen` = hit-stop: buffer inputs but don't simulate. */
  update(bits, opp, frozen) {
    const pressed = bits & ~this.prev;
    this.prev = bits;
    for (const b of this.buf) b.age++;
    this.buf = this.buf.filter((b) => b.age <= CFG.BUFFER);
    for (const bit of [BTN.P, BTN.K, BTN.S]) if (pressed & bit) this.buf.push({ bit, age: 0 });
    if (frozen) return;

    this.t++;
    if (this.inv > 0) this.inv--;
    const up = !!(bits & BTN.UP);
    const down = !!(bits & BTN.DOWN);
    const blockHeld = !!(bits & BTN.B);
    const dirX = ((bits & BTN.RIGHT) ? 1 : 0) - ((bits & BTN.LEFT) ? 1 : 0);
    this.walking = false;

    switch (this.state) {
      case 'ground': {
        this.face(opp);
        if (this.landLag > 0) {
          this.landLag--;
          this.crouching = false;
          this.blocking = false;
          break;
        }
        this.hitsTaken = 0;
        this.crouching = down && !up;
        this.blocking = blockHeld;
        const atk = this.takeAttack(false);
        if (atk) { this.startMove(atk); break; }
        if (up && !down) {
          this.state = 'air';
          this.vy = CFG.JUMP_V;
          this.vx = dirX * CFG.JUMP_VX;
          this.y = 0.01;
          this.airUsed = false;
          this.crouching = false;
          this.blocking = false;
          break;
        }
        if (!this.crouching && !this.blocking && dirX) {
          const fwd = dirX === this.facing;
          this.x += dirX * (fwd ? CFG.WALK_F : CFG.WALK_B);
          this.walking = true;
          this.walkPhase += (fwd ? 1 : -1) * 0.28;
        }
        break;
      }
      case 'air': {
        this.blocking = false;
        if (!this.airUsed) {
          const atk = this.takeAttack(true);
          if (atk) this.startMove(atk);
        }
        this.airPhysics(3);
        break;
      }
      case 'attack': {
        const m = this.move;
        this.f++;
        if (m.advance && this.f >= m.advance.from && this.f < m.advance.to) {
          this.x += this.facing * m.advance.speed;
        }
        if (m.air && this.airPhysics(5)) break;
        if (this.f >= m.total) {
          this.move = null;
          this.state = m.air ? 'air' : 'ground';
          this.crouching = false;
        }
        break;
      }
      case 'hitstun':
        if (--this.stun <= 0) { this.state = 'ground'; this.hitsTaken = 0; this.lowHit = false; }
        break;
      case 'blockstun':
        this.crouching = down && !up;
        this.blocking = blockHeld;
        if (--this.stun <= 0) this.state = 'ground';
        break;
      case 'launched':
        this.vy -= CFG.GRAVITY;
        this.y += this.vy;
        if (this.y <= 0 && this.vy < 0) {
          this.y = 0; this.vy = 0;
          this.state = 'down';
          this.downT = CFG.DOWN_FRAMES;
          this.kx *= 0.5;
        }
        break;
      case 'down':
        if (--this.downT <= 0) {
          this.state = 'ground';
          this.inv = CFG.GETUP_INV;
          this.hitsTaken = 0;
        }
        break;
      case 'ko':
        if (this.y > 0 || this.vy > 0) {
          this.vy -= CFG.GRAVITY;
          this.y += this.vy;
          if (this.y <= 0) { this.y = 0; this.vy = 0; this.kx *= 0.5; }
        }
        break;
    }

    // Knockback slides: long in the air, short on the floor.
    this.x += this.kx;
    this.kx *= this.y > 0 ? 0.97 : 0.8;
    if (Math.abs(this.kx) < 0.15) this.kx = 0;
    this.x = clamp(this.x, -CFG.STAGE_HALF, CFG.STAGE_HALF);
    this.refresh();
  }

  computePose() {
    switch (this.state) {
      case 'attack': return poseAt(this.move, this.f);
      case 'air': return POSES.jump;
      case 'hitstun': return this.lowHit ? POSES.hitstunLow : POSES.hitstun;
      case 'blockstun': return this.crouching ? POSES.crouchBlock : POSES.block;
      case 'launched': return POSES.airhit;
      case 'down': return POSES.down;
      case 'ko': return POSES.ko;
    }
    if (this.victory) return POSES.victory;
    if (this.landLag > 0) return POSES.land;
    if (this.crouching) return this.blocking ? POSES.crouchBlock : POSES.crouch;
    if (this.blocking) return POSES.block;
    if (this.walking) {
      const s = Math.sin(this.walkPhase);
      return pose('block', {
        lean: 0.12,
        aF: [0.7, 2.0],
        aB: [0.35, 2.3],
        lF: [0.1 + 0.5 * s, 0.35 + 0.5 * Math.max(0, -Math.sin(this.walkPhase + 0.8))],
        lB: [0.1 - 0.5 * s, 0.35 + 0.5 * Math.max(0, Math.sin(this.walkPhase + 0.8))],
      });
    }
    const b = Math.sin(this.t * 0.07);
    return pose('idle', { lean: 0.12 + b * 0.02, lF: [0.32, 0.35 + b * 0.06], lB: [-0.28, 0.15 + b * 0.04] });
  }

  refresh(snap = false) {
    const target = this.computePose();
    // Attacks use exact keyframes so drawn limbs and hitboxes agree; everything else eases.
    this.pose = snap || this.state === 'attack' ? target : lerpPose(this.pose, target, 0.45);
    this.joints = solve(this.pose, this.x, this.y, this.facing);
    this.hurt = bodyBox(this.joints, 22);
  }
}

// One fighter: state machine + physics. Pure logic, no DOM, so it runs under `node --test`.
// World space: x across the stage, y up from the floor, 60 updates per second.

import { BTN } from '../shared/protocol.js';
import { pickMove, poseAt } from './moves.js';
import { CHARACTERS } from './characters.js';
import { POSES, pose, lerpPose, solve, segmentBox, bodyBox, BONES } from './stick.js';

export const CFG = {
  GRAVITY: 0.85,
  STAGE_HALF: 520,
  BUFFER: 5, // frames an attack press is remembered
  DOWN_FRAMES: 42,
  GETUP_INV: 12,
  CROUCH_WALK: 0.5, // crouch-walk speed as a fraction of walk speed
  HEAL_HP: 20, // HP restored by a full, uninterrupted heal
  HEAL_FRAMES: 240, // channel length (4s)
  HEAL_CD: 720, // cooldown from the press, interrupted or not (12s)
};
const HEAL_TICK = CFG.HEAL_FRAMES / CFG.HEAL_HP; // frames per 1 HP, so HP stays an integer
// Anything but the heal button itself breaks the channel.
const HEAL_BREAK = BTN.UP | BTN.DOWN | BTN.LEFT | BTN.RIGHT | BTN.P | BTN.K | BTN.B | BTN.S;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Fighter {
  constructor(slot, char = CHARACTERS.ronin) {
    this.slot = slot;
    this.char = char;
    this.reset(0, 1);
  }

  reset(x, facing) {
    Object.assign(this, {
      x, y: 0, vx: 0, vy: 0, kx: 0, facing,
      hp: this.char.stats.hp,
      state: 'ground', // ground | air | attack | hitstun | blockstun | launched | down | ko
      f: 0, stun: 0, move: null, moveName: null, hitsDone: 0,
      crouching: false, blocking: false, walking: false, lowHit: false,
      landLag: 0, airUsed: false, inv: 0, downT: 0,
      prev: 0, buf: [], hitsTaken: 0, walkPhase: 0, t: 0, victory: false,
      spawns: [], // projectiles this fighter launched this frame; the match collects them
      cooldown: 0, cooldownMax: 0, // special-move cooldown, in frames
      cdStarted: false, denied: false, // one-frame flags the match turns into events
      healT: 0, healCd: 0, healCdMax: 0, // heal channel progress and its cooldown, in frames
      healStarted: false, healDenied: false, // one-frame flags, like cdStarted/denied
    });
    this.pose = pose('idle');
    this.refresh(true);
  }

  get invulnerable() {
    return this.inv > 0 || this.state === 'launched' || this.state === 'down' || this.state === 'ko';
  }

  /** The first not-yet-landed hit whose window is open this frame: { idx, hit, box } or null. */
  get activeHit() {
    if (this.state !== 'attack') return null;
    const hits = this.move.hits;
    for (let i = 0; i < hits.length; i++) {
      if (this.hitsDone & (1 << i)) continue;
      const h = hits[i];
      if (this.f >= h.startup && this.f < h.startup + h.active) {
        return { idx: i, hit: h, box: segmentBox(this.joints[h.hit.seg[0]], this.joints[h.hit.seg[1]], h.hit.pad) };
      }
    }
    return null;
  }

  /** Active attack hitbox this frame, or null (debug drawing). */
  get hitbox() {
    return this.activeHit?.box ?? null;
  }

  face(opp) {
    if (Math.abs(opp.x - this.x) > 1) this.facing = opp.x >= this.x ? 1 : -1;
  }

  takeAttack(air, fwd) {
    if (!this.buf.length) return null;
    let bit = 0;
    for (const b of [BTN.S, BTN.K, BTN.P]) {
      if (b === BTN.S && this.cooldown > 0) continue; // a buffered press still fires if the cooldown ends within the buffer window
      if (this.buf.some((e) => e.bit === b)) { bit = b; break; }
    }
    const name = pickMove(this.char, bit, { air, crouching: this.crouching, fwd });
    if (name) this.buf = [];
    return name;
  }

  /** Start healing if it was pressed (buffered), is off cooldown, and there's HP to restore. */
  takeHeal() {
    const i = this.buf.findIndex((e) => e.bit === BTN.H);
    if (i < 0 || this.healCd > 0 || this.hp >= this.char.stats.hp) return false;
    this.buf.splice(i, 1);
    this.state = 'heal';
    this.healT = 0;
    this.healCd = this.healCdMax = CFG.HEAL_CD;
    this.healStarted = true;
    this.crouching = false;
    this.blocking = false;
    return true;
  }

  startMove(name) {
    const m = this.char.moves[name];
    this.state = 'attack';
    this.move = m;
    this.moveName = name;
    this.f = 0;
    this.hitsDone = 0;
    this.crouching = !!m.crouch;
    this.blocking = false;
    if (m.cooldown) {
      this.cooldown = this.cooldownMax = m.cooldown;
      this.cdStarted = true;
    }
    if (m.air) {
      this.airUsed = true;
      if (m.airBoost) {
        this.vy = m.airBoost.vy;
        this.vx = this.facing * m.airBoost.vx;
      }
    }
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
    for (const bit of [BTN.P, BTN.K, BTN.S, BTN.H]) if (pressed & bit) this.buf.push({ bit, age: 0 });
    if ((pressed & BTN.S) && this.cooldown > 0) this.denied = true; // tell the phone it isn't ready
    if ((pressed & BTN.H) && this.state !== 'heal' && (this.healCd > 0 || this.hp >= this.char.stats.hp)) this.healDenied = true;
    if (frozen) return;

    const st = this.char.stats;
    this.t++;
    if (this.inv > 0) this.inv--;
    if (this.cooldown > 0) this.cooldown--;
    if (this.healCd > 0) this.healCd--;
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
        const atk = this.takeAttack(false, dirX !== 0 && dirX === this.facing);
        if (atk) { this.startMove(atk); break; }
        if (this.takeHeal()) break;
        if (up && !down) {
          this.state = 'air';
          this.vy = st.jumpV;
          this.vx = dirX * st.jumpVx;
          this.y = 0.01;
          this.airUsed = false;
          this.crouching = false;
          this.blocking = false;
          break;
        }
        if (!this.blocking && dirX) {
          const fwd = dirX === this.facing;
          const k = this.crouching ? CFG.CROUCH_WALK : 1;
          this.x += dirX * (fwd ? st.walkF : st.walkB) * k;
          this.walking = true;
          this.walkPhase += (fwd ? 1 : -1) * 0.28 * k;
        }
        break;
      }
      case 'air': {
        this.blocking = false;
        if (!this.airUsed) {
          const atk = this.takeAttack(true, false);
          if (atk) this.startMove(atk);
        }
        this.airPhysics(3);
        break;
      }
      case 'attack': {
        const m = this.move;
        this.f++;
        if (m.spawn && this.f === m.spawn.frame) this.spawns.push(m.spawn);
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
      case 'heal': {
        // A hit moves the fighter out of this state in the match; inputs end it here.
        if (bits & HEAL_BREAK) { this.state = 'ground'; break; }
        this.healT++;
        if (this.healT % HEAL_TICK === 0) this.hp = Math.min(this.char.stats.hp, this.hp + 1);
        if (this.healT >= CFG.HEAL_FRAMES || this.hp >= this.char.stats.hp) this.state = 'ground';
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
      case 'heal': {
        const b = Math.sin(this.healT * 0.12);
        return pose('heal', { lean: POSES.heal.lean + b * 0.03 });
      }
      case 'launched': return POSES.airhit;
      case 'down': return POSES.down;
      case 'ko': return POSES.ko;
    }
    if (this.victory) return POSES.victory;
    if (this.landLag > 0) return POSES.land;
    if (this.crouching) {
      if (this.blocking) return POSES.crouchBlock;
      if (!this.walking) return POSES.crouch;
      // Crouch-walk: a small knee shuffle on the crouch pose.
      const s = Math.sin(this.walkPhase);
      const c = POSES.crouch;
      return pose('crouch', {
        lF: [c.lF[0] + 0.15 * s, c.lF[1] + 0.12 * Math.max(0, -s)],
        lB: [c.lB[0] - 0.15 * s, c.lB[1] + 0.12 * Math.max(0, s)],
      });
    }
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
    const look = this.char.look;
    this.joints = solve(this.pose, this.x, this.y, this.facing, look);
    this.hurt = bodyBox(this.joints, this.char.stats.body, BONES.HEAD_R * look.scale);
  }
}

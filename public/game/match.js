// Match: two fighters, combat resolution, rounds, best-of-3. No DOM; the display drives step().
//
// Phases: lobby -> intro -> fight -> roundEnd -> (intro | matchEnd)
// step() clears and refills `events`; the display reads them right after each step.

import { Fighter, CFG } from './fighter.js';

export const ROUND_FRAMES = 60 * 60;
export const INTRO_FRAMES = 110;
export const ROUND_END_FRAMES = 170;
export const WINS_NEEDED = 2;

const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export class Match {
  constructor() {
    this.fighters = [new Fighter('p1'), new Fighter('p2')];
    this.events = [];
    this.phase = 'lobby';
    this.phaseFrame = 0;
    this.paused = false;
    this.wins = [0, 0];
    this.roundNo = 1;
    this.timer = ROUND_FRAMES;
    this.hitstop = 0;
    this.roundWinner = null; // 0 | 1 | null (draw)
    this.matchWinner = null;
    this.koSlow = false;
    this.resetFighters();
  }

  /** Begin a fresh best-of-3 (also used for rematch). */
  start() {
    this.wins = [0, 0];
    this.roundNo = 1;
    this.matchWinner = null;
    this.startRound();
  }

  backToLobby() {
    this.phase = 'lobby';
    this.phaseFrame = 0;
    this.matchWinner = null;
    this.wins = [0, 0];
    this.hitstop = 0;
    this.resetFighters();
  }

  resetFighters() {
    this.fighters[0].reset(-140, 1);
    this.fighters[1].reset(140, -1);
  }

  startRound() {
    this.resetFighters();
    this.phase = 'intro';
    this.phaseFrame = 0;
    this.timer = ROUND_FRAMES;
    this.hitstop = 0;
    this.roundWinner = null;
    this.koSlow = false;
  }

  /** Playback speed multiplier for the display's accumulator (KO slow-mo). */
  get timeScale() {
    return this.phase === 'roundEnd' && this.koSlow && this.phaseFrame < 80 ? 0.3 : 1;
  }

  get seconds() {
    return Math.ceil(this.timer / 60);
  }

  /** @param {[number, number]} inputs held-button bitmasks for p1, p2 */
  step(inputs) {
    this.events = [];
    if (this.paused) return;
    this.phaseFrame++;

    const live = this.phase === 'fight';
    const bits = live ? inputs : [0, 0];
    const frozen = this.hitstop > 0;
    if (frozen) this.hitstop--;

    const [a, b] = this.fighters;
    a.update(bits[0], b, frozen);
    b.update(bits[1], a, frozen);
    if (frozen) return;

    this.resolvePush();
    if (live) this.resolveHits();

    switch (this.phase) {
      case 'intro':
        if (this.phaseFrame >= INTRO_FRAMES) {
          this.phase = 'fight';
          this.phaseFrame = 0;
          this.events.push({ type: 'fight' });
        }
        break;
      case 'fight':
        this.timer--;
        if (a.hp <= 0 || b.hp <= 0) this.endRound('ko');
        else if (this.timer <= 0) this.endRound('time');
        break;
      case 'roundEnd': {
        if (this.phaseFrame === 50 && this.roundWinner !== null) {
          const w = this.fighters[this.roundWinner];
          if (w.state === 'ground') w.victory = true;
        }
        if (this.phaseFrame >= ROUND_END_FRAMES) {
          if (this.matchWinner !== null) {
            this.phase = 'matchEnd';
            this.phaseFrame = 0;
            this.events.push({ type: 'matchEnd', winner: this.matchWinner });
          } else {
            this.roundNo++;
            this.startRound();
          }
        }
        break;
      }
    }
  }

  endRound(reason) {
    const [a, b] = this.fighters;
    this.phase = 'roundEnd';
    this.phaseFrame = 0;
    this.koSlow = reason === 'ko';
    if (a.hp === b.hp) {
      this.roundWinner = null;
      this.wins[0]++;
      this.wins[1]++; // a draw gives both a point
    } else {
      this.roundWinner = a.hp > b.hp ? 0 : 1;
      this.wins[this.roundWinner]++;
    }
    const [w0, w1] = this.wins;
    if (Math.max(w0, w1) >= WINS_NEEDED && w0 !== w1) this.matchWinner = w0 > w1 ? 0 : 1;
    this.events.push({ type: 'roundEnd', reason, winner: this.roundWinner });
  }

  resolvePush() {
    const [a, b] = this.fighters;
    if (a.y > 70 || b.y > 70) return; // jumping over is allowed
    const min = CFG.PUSH_W * 2;
    const dx = b.x - a.x;
    const gap = Math.abs(dx);
    if (gap >= min) return;
    const dir = dx === 0 ? (a.facing > 0 ? 1 : -1) : Math.sign(dx);
    const half = (min - gap) / 2;
    a.x -= dir * half;
    b.x += dir * half;
    // Whoever is stuck on the wall passes the remaining push to the other fighter.
    const lim = CFG.STAGE_HALF;
    const clamp = (v) => Math.max(-lim, Math.min(lim, v));
    const aWall = clamp(a.x) !== a.x;
    const bWall = clamp(b.x) !== b.x;
    a.x = clamp(a.x);
    b.x = clamp(b.x);
    if (Math.abs(b.x - a.x) < min) {
      if (aWall) b.x = clamp(a.x + dir * min);
      else if (bWall) a.x = clamp(b.x - dir * min);
    }
  }

  resolveHits() {
    // Collect first, apply after, so simultaneous hits trade instead of favouring p1.
    const hits = [];
    for (let i = 0; i < 2; i++) {
      const att = this.fighters[i];
      const def = this.fighters[1 - i];
      const hb = att.hitbox;
      if (!hb || def.invulnerable) continue;
      if (!overlap(hb, def.hurt)) continue;
      const m = att.move;
      if (m.level === 'high' && def.crouching) continue; // ducks under
      const canBlock = def.blocking && (def.state === 'ground' || def.state === 'blockstun');
      const blocked = canBlock && (m.level === 'low' ? def.crouching : !def.crouching);
      const ox0 = Math.max(hb.x, def.hurt.x);
      const ox1 = Math.min(hb.x + hb.w, def.hurt.x + def.hurt.w);
      const oy0 = Math.max(hb.y, def.hurt.y);
      const oy1 = Math.min(hb.y + hb.h, def.hurt.y + def.hurt.h);
      hits.push({ i, att, def, m, blocked, x: (ox0 + ox1) / 2, y: (oy0 + oy1) / 2 });
    }

    let stop = 0;
    for (const h of hits) {
      const { att, def, m } = h;
      att.hitDone = true;
      const dir = att.facing;
      const atWall = Math.abs(def.x) >= CFG.STAGE_HALF - 1;

      if (h.blocked) {
        def.state = 'blockstun';
        def.stun = m.blockstun;
        def.move = null;
        def.kx = dir * m.pushBlock;
        if (atWall) att.kx = -dir * m.pushBlock * 0.7;
        stop = Math.max(stop, m.hitstop - 1);
        this.events.push({ type: 'block', slot: 1 - h.i, by: h.i, x: h.x, y: h.y, level: m.level });
      } else {
        def.hitsTaken++;
        const scale = Math.max(0.5, 1 - 0.12 * (def.hitsTaken - 1));
        const dmg = Math.max(1, Math.round(m.damage * scale));
        def.hp = Math.max(0, def.hp - dmg);
        def.move = null;
        def.buf = [];
        def.crouching = false;
        def.blocking = false;
        const wasAir = def.y > 0;
        if (def.hp <= 0) {
          def.state = 'ko';
          def.y = Math.max(def.y, 1);
          def.vy = 9;
          def.kx = dir * 7;
        } else if (m.launch) {
          def.state = 'launched';
          def.y = Math.max(def.y, 1);
          def.vy = m.launch.vy;
          def.kx = dir * m.launch.kx;
        } else if (wasAir) {
          def.state = 'launched';
          def.vy = 6;
          def.kx = dir * 3;
        } else {
          def.state = 'hitstun';
          def.stun = m.hitstun;
          def.kx = dir * m.pushHit;
          def.lowHit = m.level === 'low';
        }
        if (atWall && def.state === 'hitstun') att.kx = -dir * m.pushHit * 0.8;
        stop = Math.max(stop, m.hitstop);
        this.events.push({
          type: 'hit', slot: 1 - h.i, by: h.i, x: h.x, y: h.y,
          dmg, level: m.level, heavy: !!m.heavy, combo: def.hitsTaken, ko: def.hp <= 0,
        });
      }
    }
    if (stop) this.hitstop = stop;
    if (hits.length) for (const f of this.fighters) f.refresh(true);
  }
}

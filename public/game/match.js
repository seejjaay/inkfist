// Match: two fighters, combat resolution, rounds, best-of-3. No DOM; the display drives step().
//
// Phases: lobby -> intro -> fight -> roundEnd -> (intro | matchEnd)
// step() clears and refills `events`; the display reads them right after each step.

import { Fighter, CFG } from './fighter.js';
import { characterAt, ROSTER_IDS } from './characters.js';

export const ROUND_FRAMES = 60 * 60;
export const INTRO_FRAMES = 110;
export const ROUND_END_FRAMES = 170;
export const WINS_NEEDED = 2;

const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const GRABBABLE = ['ground', 'blockstun', 'hitstun', 'attack', 'heal'];

export class Match {
  constructor() {
    this.picks = [0, 0]; // roster index per player, applied when a round is set up
    this.fighters = [new Fighter('p1', characterAt(0)), new Fighter('p2', characterAt(0))];
    this.projectiles = [];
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

  /** Choose a fighter. In the lobby the preview updates at once; otherwise it applies to the next match. */
  setPick(i, index) {
    const n = ROSTER_IDS.length;
    this.picks[i] = ((index % n) + n) % n;
    if (this.phase === 'lobby') this.resetFighters();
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
    this.projectiles = [];
    this.resetFighters();
  }

  resetFighters() {
    this.fighters.forEach((f, i) => { f.char = characterAt(this.picks[i]); });
    this.fighters[0].reset(-140, 1);
    this.fighters[1].reset(140, -1);
  }

  startRound() {
    this.resetFighters();
    this.projectiles = [];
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
    this.collectSpawns();
    if (frozen) return;

    this.resolvePush();
    if (live) {
      for (const p of this.projectiles) { p.x += p.vx; p.life--; }
      this.resolveHits();
      this.projectiles = this.projectiles.filter((p) => !p.dead && p.life > 0 && Math.abs(p.x) < CFG.STAGE_HALF + 300);
    }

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
    this.projectiles = [];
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

  /** Projectiles a fighter launched this frame become match-owned objects. */
  collectSpawns() {
    this.fighters.forEach((f, i) => {
      for (const sp of f.spawns) {
        const j = f.joints[sp.joint];
        this.projectiles.push({ owner: i, x: j.x, y: j.y, vx: f.facing * sp.vx, life: sp.life, r: sp.r, spec: sp });
      }
      f.spawns.length = 0;
      if (f.cdStarted) { this.events.push({ type: 'special', slot: i, frames: f.cooldownMax }); f.cdStarted = false; }
      if (f.denied) { this.events.push({ type: 'denied', slot: i }); f.denied = false; }
      if (f.healStarted) { this.events.push({ type: 'heal', slot: i, frames: f.healCdMax }); f.healStarted = false; }
      if (f.healDenied) { this.events.push({ type: 'denied', slot: i, what: 'heal' }); f.healDenied = false; }
    });
  }

  resolvePush() {
    const [a, b] = this.fighters;
    if (a.y > 70 || b.y > 70) return; // jumping over is allowed
    const min = a.char.stats.push + b.char.stats.push;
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

  /** Would `hit` connect with `def` right now? Returns { blocked } or null if it whiffs. */
  judge(hit, def) {
    if (hit.grab) {
      // Throws ignore block but need a grounded target.
      return def.y > 0 || !GRABBABLE.includes(def.state) ? null : { blocked: false };
    }
    if (hit.level === 'high' && def.crouching) return null; // ducks under
    const canBlock = def.blocking && (def.state === 'ground' || def.state === 'blockstun');
    return { blocked: canBlock && (hit.level === 'low' ? def.crouching : !def.crouching) };
  }

  resolveHits() {
    // Collect first, apply after, so simultaneous hits trade instead of favouring p1.
    const found = [];
    const add = (owner, def, hit, box, src) => {
      if (def.invulnerable || !overlap(box, def.hurt)) return;
      const j = this.judge(hit, def);
      if (!j) return;
      const ox0 = Math.max(box.x, def.hurt.x);
      const ox1 = Math.min(box.x + box.w, def.hurt.x + def.hurt.w);
      const oy0 = Math.max(box.y, def.hurt.y);
      const oy1 = Math.min(box.y + box.h, def.hurt.y + def.hurt.h);
      found.push({ owner, def, hit, blocked: j.blocked, x: (ox0 + ox1) / 2, y: (oy0 + oy1) / 2, ...src });
    };

    for (let i = 0; i < 2; i++) {
      const ah = this.fighters[i].activeHit;
      if (ah) add(i, this.fighters[1 - i], ah.hit, ah.box, { att: this.fighters[i], idx: ah.idx });
    }
    for (const p of this.projectiles) {
      const box = { x: p.x - p.r, y: p.y - p.r, w: p.r * 2, h: p.r * 2 };
      add(p.owner, this.fighters[1 - p.owner], p.spec, box, { proj: p });
    }

    let stop = 0;
    for (const h of found) {
      const { def, hit } = h;
      const dir = h.proj ? Math.sign(h.proj.vx) : h.att.facing;
      const atWall = Math.abs(def.x) >= CFG.STAGE_HALF - 1;
      if (h.att) h.att.hitsDone |= 1 << h.idx;
      if (h.proj) h.proj.dead = true;

      if (h.blocked) {
        def.state = 'blockstun';
        def.stun = hit.blockstun;
        def.move = null;
        def.kx = dir * hit.pushBlock;
        if (atWall && h.att) h.att.kx = -dir * hit.pushBlock * 0.7;
        stop = Math.max(stop, hit.hitstop - 1);
        this.events.push({ type: 'block', slot: 1 - h.owner, by: h.owner, x: h.x, y: h.y, level: hit.level });
      } else {
        if (def.state === 'heal') this.events.push({ type: 'healBreak', slot: 1 - h.owner, x: def.x, y: def.y + 150 });
        def.hitsTaken++;
        const scale = Math.max(0.5, 1 - 0.12 * (def.hitsTaken - 1));
        const dmg = Math.max(1, Math.round(hit.damage * scale));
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
        } else if (hit.launch) {
          def.state = 'launched';
          def.y = Math.max(def.y, 1);
          def.vy = hit.launch.vy;
          def.kx = dir * hit.launch.kx;
        } else if (wasAir) {
          def.state = 'launched';
          def.vy = 6;
          def.kx = dir * 3;
        } else {
          def.state = 'hitstun';
          def.stun = hit.hitstun;
          def.kx = dir * hit.pushHit;
          def.lowHit = hit.level === 'low';
        }
        if (atWall && def.state === 'hitstun' && h.att) h.att.kx = -dir * hit.pushHit * 0.8;
        stop = Math.max(stop, hit.hitstop);
        this.events.push({
          type: 'hit', slot: 1 - h.owner, by: h.owner, x: h.x, y: h.y,
          dmg, level: hit.level, heavy: !!hit.heavy, grab: !!hit.grab, combo: def.hitsTaken, ko: def.hp <= 0,
        });
      }
    }
    if (stop) this.hitstop = stop;
    if (found.length) for (const f of this.fighters) f.refresh(true);
  }
}

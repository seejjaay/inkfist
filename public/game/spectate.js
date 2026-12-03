// Spectating. The monitor is authoritative; it streams compact snapshots (~30/s, only while
// someone is watching) and a spectator page rebuilds a Match-shaped object for the Renderer.
// Pure logic (no DOM) so it's unit-tested alongside the sim.

import { Match } from './match.js';
import { lerpPose, solve } from './stick.js';
import { characterAt, ROSTER_IDS } from './characters.js';

const r1 = (n) => Math.round(n * 10) / 10;
const r3 = (n) => Math.round(n * 1000) / 1000;

/**
 * @param {Match} match
 * @param {{ev?: object[], rd?: boolean[], pm?: string|null}} extra events since the last snapshot,
 *        ready flags for the rematch prompt, and the "reconnecting" message if paused
 */
export function snapshot(match, extra = {}) {
  return {
    ph: match.phase,
    pf: match.phaseFrame,
    w: match.wins,
    rn: match.roundNo,
    tm: match.timer,
    rw: match.roundWinner,
    mw: match.matchWinner,
    ko: match.koSlow ? 1 : 0,
    f: match.fighters.map((f) => ({
      x: r1(f.x),
      y: r1(f.y),
      fc: f.facing,
      ch: ROSTER_IDS.indexOf(f.char.id),
      st: f.state,
      hp: f.hp,
      cd: f.cooldown,
      cm: f.cooldownMax,
      hc: f.healCd,
      hm: f.healCdMax,
      ht: f.healT,
      inv: f.inv > 0 ? 1 : 0,
      vic: f.victory ? 1 : 0,
      p: [f.pose.lean, ...f.pose.aF, ...f.pose.aB, ...f.pose.lF, ...f.pose.lB].map(r3),
    })),
    pj: match.projectiles.map((p) => [r1(p.x), r1(p.y), p.owner, p.r, Math.sign(p.vx)]),
    ev: (extra.ev || []).map((e) => ({ ...e, x: e.x && r1(e.x), y: e.y && r1(e.y) })),
    rd: extra.rd || [false, false],
    pm: extra.pm || null,
  };
}

const toPose = (a) => ({ lean: a[0], aF: [a[1], a[2]], aB: [a[3], a[4]], lF: [a[5], a[6]], lB: [a[7], a[8]] });

export class Spectator {
  constructor() {
    this.match = new Match();
    this.targets = [null, null];
    this.ready = [false, false];
    this.pausedMsg = null;
    this.got = false;
    this.pf = 0;
    this.t0 = 0;
  }

  /** Apply one snapshot. Discrete state is taken as-is; positions and pose are eased in tick(). */
  apply(s, now = performance.now()) {
    const m = this.match;
    m.phase = s.ph;
    m.wins = s.w;
    m.roundNo = s.rn;
    m.timer = s.tm;
    m.roundWinner = s.rw;
    m.matchWinner = s.mw;
    m.koSlow = !!s.ko;
    m.phaseFrame = this.pf = s.pf;
    this.t0 = now;
    this.ready = s.rd;
    this.pausedMsg = s.pm;
    s.f.forEach((fs, i) => {
      const f = m.fighters[i];
      f.state = fs.st;
      f.hp = fs.hp;
      f.cooldown = fs.cd;
      f.cooldownMax = fs.cm;
      f.healCd = fs.hc ?? 0;
      f.healCdMax = fs.hm ?? 0;
      f.healT = fs.ht ?? 0;
      f.inv = fs.inv;
      f.victory = !!fs.vic;
      f.facing = fs.fc;
      f.char = characterAt(fs.ch);
      const first = !this.targets[i];
      this.targets[i] = { x: fs.x, y: fs.y, pose: toPose(fs.p) };
      if (first) {
        f.x = fs.x;
        f.y = fs.y;
        f.pose = this.targets[i].pose;
      }
    });
    m.projectiles = (s.pj || []).map(([x, y, owner, r, dir]) => ({ x, y, owner, r, vx: dir }));
    this.got = true;
    return s.ev;
  }

  /** Call once per rendered frame: ease toward the latest snapshot and rebuild joints. */
  tick(now = performance.now()) {
    if (!this.got) return;
    const m = this.match;
    // Snapshots arrive at ~30 Hz; keep the banner animation clock moving between them.
    if (!this.pausedMsg) m.phaseFrame = this.pf + Math.min(6, (now - this.t0) * 0.06);
    m.fighters.forEach((f, i) => {
      const t = this.targets[i];
      const k = Math.abs(t.x - f.x) > 220 ? 1 : 0.55; // snap across round resets
      f.x += (t.x - f.x) * k;
      f.y += (t.y - f.y) * k;
      f.pose = lerpPose(f.pose, t.pose, k);
      f.joints = solve(f.pose, f.x, f.y, f.facing, f.char.look);
    });
  }
}

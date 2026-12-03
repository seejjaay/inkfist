// Canvas renderer: sketchbook-ink look. Lines are re-jittered ~12x/second so everything
// looks hand-redrawn; hits become ink splats; the camera zooms to keep both fighters framed.

import { BONES } from './stick.js';
import { CFG } from './fighter.js';
import { INTRO_FRAMES, WINS_NEEDED } from './match.js';

const PAPER = '#efe7d4';
const INK = '#1b1612';
const SLOT = [
  { ink: '#c9372c', wash: 'rgba(201,55,44,0.16)', name: 'P1' },
  { ink: '#1d3f72', wash: 'rgba(29,63,114,0.16)', name: 'P2' },
];
const HEAL = '#3f7a3a'; // muted ink green: the one non-slot colour, used only for healing
const FONT = '"Segoe Print","Bradley Hand","Marker Felt","Comic Sans MS",cursive';

const frac = (n) => n - Math.floor(n);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.t = 0;
    this.shake = 0;
    this.splats = [];
    this.floaters = [];
    this.combo = { slot: 0, n: 0, life: 0 };
    this.ghost = [0, 0]; // trailing "damage taken" bar; snaps up to full health, drains slowly
    this.cam = { x: 0, view: 1100 };
    this.flash = 0;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = innerWidth;
    this.h = innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
    this.dpr = dpr;
    this.u = clamp(this.w / 1920, 0.55, 1.4); // HUD unit
    this.paper = this.makePaper();
  }

  makePaper() {
    const c = document.createElement('canvas');
    c.width = Math.round(this.w);
    c.height = Math.round(this.h);
    const g = c.getContext('2d');
    g.fillStyle = PAPER;
    g.fillRect(0, 0, c.width, c.height);
    // fibres + specks
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const n = (c.width * c.height) / 260;
    for (let i = 0; i < n; i++) {
      g.fillStyle = `rgba(90,70,40,${0.025 + rnd() * 0.05})`;
      g.fillRect(rnd() * c.width, rnd() * c.height, 1 + rnd() * 1.6, 1 + rnd() * 1.6);
    }
    const v = g.createRadialGradient(c.width / 2, c.height * 0.45, c.height * 0.3, c.width / 2, c.height / 2, c.width * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(70,50,20,0.28)');
    g.fillStyle = v;
    g.fillRect(0, 0, c.width, c.height);
    return c;
  }

  // ---------- effects from match events ----------

  onEvent(ev, match) {
    if (ev.type === 'hit') {
      const heavy = ev.heavy || ev.ko;
      this.splats.push({ x: ev.x, y: ev.y, life: 16, max: 16, r: 20 + ev.dmg * 1.8, seed: Math.random() * 100, kind: 'hit' });
      this.floaters.push({ x: ev.x, y: ev.y + 30, life: 44, text: String(ev.dmg), slot: ev.by, big: heavy });
      this.shake = Math.max(this.shake, heavy ? 14 : 5);
      if (ev.combo >= 2) this.combo = { slot: ev.by, n: ev.combo, life: 80 };
      if (ev.ko) this.flash = 1;
    } else if (ev.type === 'healBreak') {
      this.floaters.push({ x: ev.x, y: ev.y, life: 44, text: 'BROKEN', slot: 1 - ev.slot, big: false });
    } else if (ev.type === 'block') {
      this.splats.push({ x: ev.x, y: ev.y, life: 10, max: 10, r: 30, seed: Math.random() * 100, kind: 'block' });
      this.shake = Math.max(this.shake, 2);
    }
  }

  // ---------- camera / transforms ----------

  updateCamera(match) {
    const [a, b] = match.fighters;
    const dist = Math.abs(a.x - b.x);
    const view = clamp(dist + 480, 900, 1320);
    const mid = (a.x + b.x) / 2;
    const lim = Math.max(0, CFG.STAGE_HALF + 120 - view / 2);
    const tx = clamp(mid, -lim, lim);
    this.cam.x = lerp(this.cam.x, tx, 0.16);
    this.cam.view = lerp(this.cam.view, view, 0.1);
  }

  sx(x) { return (x - this.cam.x) * this.scale + this.w / 2; }
  sy(y) { return this.groundY - y * this.scale; }

  // ---------- main draw ----------

  draw(match, opts = {}) {
    const { ctx } = this;
    this.t++;
    this.updateCamera(match);
    this.scale = this.w / this.cam.view;
    this.groundY = this.h * 0.8;
    this.seed = Math.floor(this.t / 5); // jitter pattern changes ~12 times a second

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.drawImage(this.paper, 0, 0, this.w, this.h);

    this.shake *= 0.84;
    const shx = (Math.random() - 0.5) * this.shake;
    const shy = (Math.random() - 0.5) * this.shake;
    ctx.save();
    ctx.translate(shx, shy);

    this.drawStage();
    for (let i = 0; i < 2; i++) this.drawShadow(match.fighters[i]);
    // the fighter who is being hit draws first so attackers' limbs read on top
    const order = match.fighters[0].state === 'attack' ? [1, 0] : [0, 1];
    for (const i of order) this.drawFighter(match.fighters[i], i, opts.debug);
    this.drawProjectiles(match);
    this.drawHealing(match);
    this.drawEffects();
    if (opts.debug) this.drawDebug(match);
    ctx.restore();

    if (opts.hud !== false) this.drawHud(match, opts);
    if (this.flash > 0.01) {
      ctx.fillStyle = `rgba(239,231,212,${this.flash * 0.55})`;
      ctx.fillRect(0, 0, this.w, this.h);
      this.flash *= 0.85;
    }
  }

  // ---------- helpers ----------

  wob(i) {
    return frac(Math.sin((this.seed + 1) * 12.9898 + i * 78.233) * 43758.5453) * 2 - 1;
  }

  /** Hand-inked line: a slightly bowed curve, drawn twice. */
  ink(ax, ay, bx, by, w, color, k = 0) {
    const { ctx } = this;
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    const j = 2.2 * this.scale;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(mx + this.wob(k) * j, my + this.wob(k + 1) * j, bx, by);
    ctx.stroke();
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = w * 0.45;
    ctx.beginPath();
    ctx.moveTo(ax + this.wob(k + 2) * j * 0.5, ay + this.wob(k + 3) * j * 0.5);
    ctx.quadraticCurveTo(mx + this.wob(k + 4) * j * 1.4, my + this.wob(k + 5) * j * 1.4, bx, by);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  drawStage() {
    const { ctx, w, h, scale } = this;
    // distant ink-wash sun, slow parallax
    const sunX = w * 0.5 - this.cam.x * 0.12 * scale;
    const sunY = this.groundY - 330 * scale;
    ctx.fillStyle = 'rgba(201,55,44,0.07)';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 150 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3 * scale;
    ctx.strokeStyle = 'rgba(27,22,18,0.22)';
    ctx.beginPath();
    for (let a = 0; a <= 56; a++) {
      const ang = (a / 56) * Math.PI * 2;
      const r = (150 + this.wob(a) * 2.5) * scale;
      const x = sunX + Math.cos(ang) * r;
      const y = sunY + Math.sin(ang) * r;
      a ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();

    // arena walls: scribbled posts
    for (const side of [-1, 1]) {
      const x = this.sx(side * (CFG.STAGE_HALF + 70));
      for (let i = 0; i < 4; i++) {
        this.ink(x + side * i * 5 * scale, this.groundY, x + side * (i * 5 + this.wob(i) * 4) * scale, this.groundY - (230 - i * 24) * scale, 3 * scale, 'rgba(27,22,18,0.55)', i * 7);
      }
    }

    // floor: thick line + hatch
    this.ink(0, this.groundY, w, this.groundY, 6 * scale, INK, 40);
    ctx.strokeStyle = 'rgba(27,22,18,0.25)';
    ctx.lineWidth = 2 * scale;
    const step = 38 * scale;
    const off = (-this.cam.x * scale) % step;
    for (let x = off - step; x < w + step; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, this.groundY + 12 * scale);
      ctx.lineTo(x - 26 * scale, this.groundY + 46 * scale);
      ctx.stroke();
    }
    const fade = ctx.createLinearGradient(0, this.groundY, 0, h);
    fade.addColorStop(0, 'rgba(27,22,18,0.06)');
    fade.addColorStop(1, 'rgba(27,22,18,0)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, this.groundY, w, h - this.groundY);
  }

  drawShadow(f) {
    const { ctx, scale } = this;
    const k = clamp(1 - f.y / 420, 0.35, 1);
    ctx.fillStyle = `rgba(27,22,18,${0.18 * k})`;
    ctx.beginPath();
    ctx.ellipse(this.sx(f.x), this.groundY + 5 * scale, 52 * scale * k, 9 * scale * k, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  drawFighter(f, idx, debug) {
    const { ctx, scale } = this;
    const j = f.joints;
    const S = (p) => ({ x: this.sx(p.x), y: this.sy(p.y) });
    const J = {};
    for (const k in j) J[k] = S(j[k]);
    const color = SLOT[idx].ink;
    const look = f.char.look;
    const lw = 7.5 * scale * look.thick;
    const k0 = idx * 31;
    const dim = f.inv > 0 && f.state === 'ground' ? 0.55 : 1;
    this.ctx.globalAlpha = dim;

    // back limbs (lighter) -> torso -> front limbs
    const back = idx === 0 ? 'rgba(201,55,44,0.7)' : 'rgba(29,63,114,0.7)';
    this.ink(J.neck.x, J.neck.y, J.elbowB.x, J.elbowB.y, lw, back, k0 + 1);
    this.ink(J.elbowB.x, J.elbowB.y, J.handB.x, J.handB.y, lw, back, k0 + 3);
    this.ink(J.hip.x, J.hip.y, J.kneeB.x, J.kneeB.y, lw, back, k0 + 5);
    this.ink(J.kneeB.x, J.kneeB.y, J.footB.x, J.footB.y, lw, back, k0 + 7);
    this.ink(J.hip.x, J.hip.y, J.neck.x, J.neck.y, lw * 1.15, color, k0 + 9);
    this.ink(J.hip.x, J.hip.y, J.kneeF.x, J.kneeF.y, lw, color, k0 + 11);
    this.ink(J.kneeF.x, J.kneeF.y, J.footF.x, J.footF.y, lw, color, k0 + 13);
    // feet + fists get a blob so they read as hands/feet, and as the hitting surface
    ctx.fillStyle = color;
    for (const p of [J.handB, J.footB, J.handF, J.footF]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, lw * 0.75, 0, Math.PI * 2);
      ctx.fill();
    }
    this.ink(J.neck.x, J.neck.y, J.elbowF.x, J.elbowF.y, lw, color, k0 + 15);
    this.ink(J.elbowF.x, J.elbowF.y, J.handF.x, J.handF.y, lw, color, k0 + 17);
    ctx.beginPath();
    ctx.arc(J.handF.x, J.handF.y, lw * 0.85, 0, Math.PI * 2);
    ctx.fill();

    // head
    const hr = BONES.HEAD_R * scale * look.scale;
    const hx = J.head.x;
    const hy = J.head.y;
    // headgear that sits behind the head: flutters, horns, feathers
    const behind = -f.facing;
    if (look.gear === 'band') {
      for (let i = 0; i < 2; i++) {
        const sway = Math.sin(this.t * 0.2 + i * 1.7) * 5 * scale;
        this.ink(hx + behind * hr * 0.8, hy - hr * 0.15 + i * 4 * scale, hx + behind * (hr * 0.8 + (26 + i * 9) * scale), hy + (sway - 6 * scale + i * 8 * scale), 3.4 * scale, color, k0 + 20 + i * 2);
      }
    } else if (look.gear === 'horns') {
      ctx.strokeStyle = INK;
      ctx.lineWidth = lw * 0.95;
      ctx.lineCap = 'round';
      for (const d of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(hx + d * hr * 0.55, hy - hr * 0.8);
        ctx.quadraticCurveTo(hx + d * hr * 1.35, hy - hr * 1.15, hx + d * hr * 1.15, hy - hr * 1.95);
        ctx.stroke();
      }
    } else if (look.gear === 'crest') {
      for (let i = 0; i < 3; i++) {
        const sway = Math.sin(this.t * 0.17 + i * 1.3) * 4 * scale;
        this.ink(hx + behind * hr * 0.15, hy - hr * 0.85, hx + behind * hr * (0.7 + i * 0.55) + sway, hy - hr * (1.7 + (i === 1 ? 0.55 : 0)), 3.6 * scale, color, k0 + 20 + i * 2);
      }
    }
    ctx.fillStyle = PAPER;
    ctx.strokeStyle = color;
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    for (let a = 0; a <= 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const r = hr * (1 + this.wob(a + k0) * 0.035);
      const x = hx + Math.cos(ang) * r;
      const y = hy + Math.sin(ang) * r;
      a ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (look.gear === 'band') {
      // band across the forehead
      this.ink(hx - hr * 0.95, hy - hr * 0.28, hx + hr * 0.95, hy - hr * 0.28, 4.2 * scale, color, k0 + 24);
    } else if (look.gear === 'crest') {
      // beak
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(hx + f.facing * hr * 0.9, hy - hr * 0.05);
      ctx.lineTo(hx + f.facing * hr * 1.85, hy + hr * 0.3);
      ctx.lineTo(hx + f.facing * hr * 0.85, hy + hr * 0.5);
      ctx.closePath();
      ctx.fill();
    }

    // face: eye toward opponent; X when hurt/KO, squint when blocking
    const ex = hx + f.facing * hr * 0.42;
    const ey = hy + hr * 0.12;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6 * scale;
    ctx.lineCap = 'round';
    const e = hr * 0.22;
    ctx.beginPath();
    if (f.state === 'ko' || f.state === 'down' || f.state === 'launched') {
      ctx.moveTo(ex - e, ey - e); ctx.lineTo(ex + e, ey + e);
      ctx.moveTo(ex + e, ey - e); ctx.lineTo(ex - e, ey + e);
    } else if (f.state === 'hitstun') {
      ctx.moveTo(ex - e, ey); ctx.lineTo(ex + e, ey);
      ctx.moveTo(ex - e, ey - e * 1.6); ctx.lineTo(ex + e, ey - e * 0.4);
    } else if (f.state === 'attack' || f.victory) {
      ctx.arc(ex, ey, e * 0.95, 0, Math.PI * 2);
      ctx.moveTo(ex + f.facing * e * 2.2, ey + hr * 0.5);
      ctx.lineTo(ex + f.facing * e * 0.2, ey + hr * 0.5);
    } else {
      ctx.moveTo(ex, ey - e); ctx.lineTo(ex, ey + e);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  drawProjectiles(match) {
    const { ctx, scale } = this;
    for (const p of match.projectiles || []) {
      const x = this.sx(p.x);
      const y = this.sy(p.y);
      const dir = Math.sign(p.vx) || 1;
      const color = SLOT[p.owner].ink;
      const r = p.r * scale;
      // streaky trail behind it, then a feather-shaped blot
      for (let i = 1; i <= 4; i++) {
        this.ink(x - dir * i * 11 * scale, y + this.wob(i + 60) * 3 * scale, x - dir * (i * 11 + 9) * scale, y + this.wob(i + 64) * 3 * scale, 3 * scale * (1 - i * 0.18), color, 70 + i);
      }
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x + dir * r * 1.9, y);
      ctx.quadraticCurveTo(x, y - r * 1.1, x - dir * r * 1.5, y);
      ctx.quadraticCurveTo(x, y + r * 1.1, x + dir * r * 1.9, y);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4 * scale;
      ctx.stroke();
    }
  }

  /** Hand-drawn plus signs drifting up off a fighter who is channelling a heal. */
  drawHealing(match) {
    const { ctx, scale } = this;
    for (const f of match.fighters) {
      if (f.state !== 'heal') continue;
      ctx.strokeStyle = HEAL;
      ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) {
        const t = frac(f.healT / 50 + k / 4); // 0 -> 1 as each plus rises
        const x = this.sx(f.x + Math.sin(k * 2.4 + this.seed * 0.3) * 38);
        const y = this.sy(40 + t * 150);
        const r = (7 + 4 * Math.sin(t * Math.PI)) * scale;
        ctx.globalAlpha = Math.sin(t * Math.PI) * 0.9;
        ctx.lineWidth = 3.5 * scale;
        ctx.beginPath();
        ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
        ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  drawEffects() {
    const { ctx, scale } = this;
    for (const s of this.splats) {
      const t = 1 - s.life / s.max; // 0 -> 1
      const x = this.sx(s.x);
      const y = this.sy(s.y);
      if (s.kind === 'hit') {
        const r = s.r * scale * (0.5 + t * 0.9);
        const spikes = 11;
        ctx.globalAlpha = clamp(1.4 - t * 1.3, 0, 1);
        ctx.fillStyle = INK;
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i++) {
          const ang = (i / (spikes * 2)) * Math.PI * 2 + s.seed;
          const rr = i % 2 ? r * 0.5 : r * (0.9 + frac(Math.sin(s.seed + i * 3.1) * 99) * 0.6);
          const px = x + Math.cos(ang) * rr;
          const py = y + Math.sin(ang) * rr;
          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = PAPER;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.32, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        ctx.globalAlpha = clamp(1.2 - t, 0, 1);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4 * scale;
        ctx.lineCap = 'round';
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath();
          ctx.arc(x, y, s.r * scale * (0.5 + t * 0.6) + i * 8 * scale, -1.0 + i * 0.1, 1.0 + i * 0.1);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      s.life--;
    }
    this.splats = this.splats.filter((s) => s.life > 0);

    for (const f of this.floaters) {
      const t = 1 - f.life / 44;
      const x = this.sx(f.x);
      const y = this.sy(f.y) - t * 60 * scale;
      ctx.globalAlpha = clamp(2 - t * 2, 0, 1);
      ctx.font = `bold ${(f.big ? 56 : 38) * scale}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 7 * scale;
      ctx.strokeStyle = PAPER;
      ctx.strokeText(f.text, x, y);
      ctx.fillStyle = SLOT[f.slot].ink;
      ctx.fillText(f.text, x, y);
      ctx.globalAlpha = 1;
      f.life--;
    }
    this.floaters = this.floaters.filter((f) => f.life > 0);
  }

  drawDebug(match) {
    const { ctx } = this;
    for (const f of match.fighters) {
      const box = (b, c) => {
        ctx.strokeStyle = c;
        ctx.lineWidth = 2;
        ctx.strokeRect(this.sx(b.x), this.sy(b.y + b.h), b.w * this.scale, b.h * this.scale);
      };
      box(f.hurt, '#0a0');
      const hb = f.hitbox;
      if (hb) box(hb, '#f0f');
    }
  }

  // ---------- HUD ----------

  text(str, x, y, size, fill, { align = 'center', stroke = PAPER, sw = 8 } = {}) {
    const { ctx, u } = this;
    ctx.font = `bold ${size * u}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (stroke) {
      ctx.lineWidth = sw * u;
      ctx.strokeStyle = stroke;
      ctx.strokeText(str, x, y);
    }
    ctx.fillStyle = fill;
    ctx.fillText(str, x, y);
  }

  drawHud(match, opts) {
    const { ctx, w, h, u } = this;
    const inLobby = match.phase === 'lobby';
    if (inLobby) return;

    const barW = w * 0.38;
    const barH = 30 * u;
    const top = 34 * u;
    const gap = 78 * u;

    for (let i = 0; i < 2; i++) {
      const f = match.fighters[i];
      this.ghost[i] += (f.hp - this.ghost[i]) * (this.ghost[i] > f.hp ? 0.04 : 1);
      const left = i === 0;
      const x0 = left ? w / 2 - gap - barW : w / 2 + gap;
      // trough
      ctx.fillStyle = 'rgba(27,22,18,0.12)';
      ctx.fillRect(x0, top, barW, barH);
      const fill = (hp, color) => {
        const fw = (barW * Math.max(0, hp)) / f.char.stats.hp;
        ctx.fillStyle = color;
        ctx.fillRect(left ? x0 + barW - fw : x0, top, fw, barH);
      };
      fill(this.ghost[i], 'rgba(27,22,18,0.35)');
      fill(f.hp, SLOT[i].ink);
      // sketchy frame
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5 * u;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const jw = (n) => this.wob(n + i * 9) * 2 * u;
      ctx.moveTo(x0 + jw(1), top + jw(2));
      ctx.lineTo(x0 + barW + jw(3), top + jw(4));
      ctx.lineTo(x0 + barW + jw(5), top + barH + jw(6));
      ctx.lineTo(x0 + jw(7), top + barH + jw(8));
      ctx.closePath();
      ctx.stroke();
      // name + round pips
      this.text(`${SLOT[i].name} · ${f.char.name}`, left ? x0 : x0 + barW, top + barH + 30 * u, 30, SLOT[i].ink, { align: left ? 'left' : 'right', sw: 6 });
      for (let p = 0; p < WINS_NEEDED; p++) {
        const px = left ? x0 + barW - p * 30 * u - 12 * u : x0 + p * 30 * u + 12 * u;
        const py = top + barH + 28 * u;
        ctx.beginPath();
        ctx.arc(px, py, 10 * u, 0, Math.PI * 2);
        ctx.fillStyle = p < match.wins[i] ? SLOT[i].ink : 'transparent';
        ctx.fill();
        ctx.lineWidth = 3.5 * u;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
    }

    // special-move meter: drains on use, refills over the cooldown, pulses when ready
    for (let i = 0; i < 2; i++) {
      const f = match.fighters[i];
      const left = i === 0;
      const mw = 270 * u;
      const mh = 16 * u;
      const x0 = left ? w / 2 - gap - barW : w / 2 + gap;
      const mx = left ? x0 : x0 + barW - mw;
      const my = top + barH + 54 * u;
      const ready = f.cooldown <= 0;
      const frac = f.cooldownMax > 0 ? 1 - f.cooldown / f.cooldownMax : 1;
      ctx.fillStyle = 'rgba(27,22,18,0.12)';
      ctx.fillRect(mx, my, mw, mh);
      const fw = mw * frac;
      ctx.fillStyle = ready ? SLOT[i].ink : 'rgba(27,22,18,0.42)';
      ctx.fillRect(left ? mx : mx + mw - fw, my, fw, mh);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3 * u;
      ctx.strokeRect(mx, my, mw, mh);
      if (ready && match.phase === 'fight' && this.t % 60 < 30) {
        ctx.strokeStyle = SLOT[i].ink;
        ctx.lineWidth = 2 * u;
        ctx.strokeRect(mx - 4 * u, my - 4 * u, mw + 8 * u, mh + 8 * u);
      }
      this.text(ready ? 'SPECIAL ★' : `${(f.cooldown / 60).toFixed(1)}s`, left ? mx + mw + 14 * u : mx - 14 * u, my + mh / 2 + 1 * u, 22, ready ? SLOT[i].ink : '#7a6a55', { align: left ? 'left' : 'right', sw: 5 });

      // heal meter: thinner, under the special meter, same drain-and-refill behaviour
      const hy = my + mh + 12 * u;
      const hh = 10 * u;
      const hReady = f.healCd <= 0;
      const hFrac = f.healCdMax > 0 ? 1 - f.healCd / f.healCdMax : 1;
      ctx.fillStyle = 'rgba(27,22,18,0.12)';
      ctx.fillRect(mx, hy, mw, hh);
      const hw = mw * hFrac;
      ctx.fillStyle = hReady ? HEAL : 'rgba(27,22,18,0.42)';
      ctx.fillRect(left ? mx : mx + mw - hw, hy, hw, hh);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5 * u;
      ctx.strokeRect(mx, hy, mw, hh);
      this.text(f.state === 'heal' ? 'HEALING' : hReady ? 'HEAL ✚' : `${(f.healCd / 60).toFixed(1)}s`, left ? mx + mw + 14 * u : mx - 14 * u, hy + hh / 2 + 1 * u, 17, hReady || f.state === 'heal' ? HEAL : '#7a6a55', { align: left ? 'left' : 'right', sw: 5 });
    }

    // timer
    const secs = match.phase === 'intro' ? 60 : match.seconds;
    ctx.beginPath();
    ctx.arc(w / 2, top + barH / 2 + 6 * u, 46 * u, 0, Math.PI * 2);
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.lineWidth = 6 * u;
    ctx.strokeStyle = INK;
    ctx.stroke();
    const urgent = secs <= 10 && match.phase === 'fight';
    this.text(String(secs), w / 2, top + barH / 2 + 10 * u, 54, urgent && this.t % 30 < 15 ? '#c9372c' : INK, { stroke: null });

    // combo
    if (this.combo.life > 0) {
      const c = this.combo;
      const left = c.slot === 0;
      const pop = 1 + Math.max(0, c.life - 74) * 0.06;
      this.text(`${c.n} HITS!`, left ? w * 0.08 : w * 0.92, h * 0.3, 54 * pop, SLOT[c.slot].ink, { align: left ? 'left' : 'right' });
      c.life--;
    }

    if (opts.watchers) {
      this.text(`👁 ${opts.watchers} watching`, w - 28 * u, h - 30 * u, 26, INK, { align: 'right', sw: 5 });
    }

    this.drawBanner(match, opts);
  }

  drawBanner(match, opts) {
    const { w, h, ctx } = this;
    const cx = w / 2;
    const cy = h * 0.42;
    const pop = (f, d = 14) => 1 + Math.max(0, 1 - f / d) * 0.6;

    if (match.phase === 'intro') {
      const f = match.phaseFrame;
      if (f < 62) {
        const final = match.wins[0] === WINS_NEEDED - 1 && match.wins[1] === WINS_NEEDED - 1;
        this.text(final ? 'FINAL ROUND' : `ROUND ${match.roundNo}`, cx, cy, 120 * pop(f), INK, { sw: 14 });
      } else if (f < INTRO_FRAMES - 10) {
        this.text('FIGHT!', cx, cy, 150 * pop(f - 62), '#c9372c', { sw: 16 });
      }
    } else if (match.phase === 'fight' && match.phaseFrame < 40) {
      // keep FIGHT! a moment into the round
      this.ctx.globalAlpha = 1 - match.phaseFrame / 40;
      this.text('FIGHT!', cx, cy, 150, '#c9372c', { sw: 16 });
      this.ctx.globalAlpha = 1;
    } else if (match.phase === 'roundEnd') {
      const f = match.phaseFrame;
      const ko = match.koSlow;
      const label = ko ? 'K.O.' : 'TIME!';
      this.text(label, cx, cy, (ko ? 200 : 150) * pop(f, 10), INK, { sw: 18 });
      if (f > 45) {
        const msg = match.roundWinner === null ? 'DRAW' : `${SLOT[match.roundWinner].name} TAKES THE ROUND`;
        this.text(msg, cx, cy + 120 * this.u, 52, match.roundWinner === null ? INK : SLOT[match.roundWinner].ink);
      }
    } else if (match.phase === 'matchEnd') {
      const f = match.phaseFrame;
      const win = match.matchWinner;
      this.text(`${SLOT[win].name} WINS!`, cx, cy, 170 * pop(f, 18), SLOT[win].ink, { sw: 18 });
      const ready = opts.ready || [false, false];
      const line = `Rematch: press PUNCH   ·   P1 ${ready[0] ? '✓' : '…'}   P2 ${ready[1] ? '✓' : '…'}`;
      ctx.globalAlpha = 0.75 + Math.sin(this.t * 0.08) * 0.25;
      this.text(line, cx, cy + 130 * this.u, 40, INK);
      ctx.globalAlpha = 1;
    }

    if (opts.pausedMsg) {
      ctx.fillStyle = 'rgba(239,231,212,0.82)';
      ctx.fillRect(0, 0, w, h);
      this.text(opts.pausedMsg, cx, h * 0.45, 70, INK, { sw: 12 });
      this.text('Match paused', cx, h * 0.45 + 90 * this.u, 36, '#7a6a55', { stroke: null });
    }
  }
}

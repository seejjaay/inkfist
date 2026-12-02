// The roster. Every character has stats, a look (the renderer reads it), an input map and its own moves.
//
// Frame-data rule of thumb used here: a move's hit leaves the attacker at about +1..+3 on hit and
// -8..-16 on block for the slow ones, so heavy moves are punishable and jabs are safe-ish.

import { pose } from './stick.js';
import { defineMove } from './moves.js';
import { ROSTER } from '../shared/roster.js';

const idle = pose('idle');
const crouch = pose('crouch');
const jump = pose('jump');

// ---------- RONIN: balanced all-rounder ----------

const ronin = {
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
  special: { // uppercut launcher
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
  rush: { // forward + special: shoulder charge that closes distance
    startup: 12, active: 4, recovery: 22,
    damage: 11, level: 'mid', hitstun: 20, blockstun: 11, pushHit: 6, pushBlock: 7, hitstop: 5,
    hit: { seg: ['neck', 'handF'], pad: 17 },
    advance: { from: 6, to: 12, speed: 6 },
    keys: [
      [0, idle],
      [6, pose(idle, { lean: 0.5, aF: [1.2, 0.3], aB: [0.9, 0.5] })],
      [12, pose(idle, { lean: 0.65, aF: [1.4, 0.2], aB: [1.0, 0.4], lF: [0.9, 0.6] })],
      [16, pose(idle, { lean: 0.65, aF: [1.4, 0.2], aB: [1.0, 0.4], lF: [0.9, 0.6] })],
      [38, idle],
    ],
  },
  rising: { // down + special: anti-air kick that pops them up
    startup: 9, active: 4, recovery: 22,
    damage: 9, level: 'mid', hitstun: 22, blockstun: 11, pushHit: 2, pushBlock: 5, hitstop: 5,
    launch: { vy: 11, kx: 2 },
    hit: { seg: ['kneeF', 'footF'], pad: 14 },
    keys: [
      [0, crouch],
      [7, pose(crouch, { lF: [0.8, 2.0], lean: 0.2 })],
      [9, pose(idle, { lF: [2.3, 0.2], lean: -0.35, aF: [0.2, 2.4] })],
      [13, pose(idle, { lF: [2.3, 0.2], lean: -0.35, aF: [0.2, 2.4] })],
      [35, idle],
    ],
  },
};

// ---------- OX: slow bruiser and grappler ----------

const ox = {
  hook: {
    startup: 7, active: 3, recovery: 13,
    damage: 8, level: 'high', hitstun: 16, blockstun: 9, pushHit: 3, pushBlock: 5, hitstop: 5,
    hit: { seg: ['elbowF', 'handF'], pad: 15 },
    keys: [
      [0, pose(idle, { aF: [0.1, 2.7], lean: -0.1 })],
      [6, pose(idle, { aF: [1.55, 0.05], lean: 0.3 })],
      [10, pose(idle, { aF: [1.55, 0.05], lean: 0.3 })],
      [23, idle],
    ],
  },
  stomp: {
    startup: 11, active: 4, recovery: 17,
    damage: 12, level: 'mid', hitstun: 20, blockstun: 11, pushHit: 6, pushBlock: 7, hitstop: 6,
    hit: { seg: ['kneeF', 'footF'], pad: 16 },
    keys: [
      [0, idle],
      [7, pose(idle, { lF: [0.9, 2.0], lean: -0.1 })],
      [10, pose(idle, { lF: [1.35, 0.1], lean: -0.3, aF: [0.2, 2.4] })],
      [15, pose(idle, { lF: [1.35, 0.1], lean: -0.3, aF: [0.2, 2.4] })],
      [32, idle],
    ],
  },
  gut: {
    crouch: true,
    startup: 7, active: 3, recovery: 11,
    damage: 7, level: 'mid', hitstun: 14, blockstun: 8, pushHit: 2, pushBlock: 4, hitstop: 4,
    hit: { seg: ['elbowF', 'handF'], pad: 14 },
    keys: [
      [0, crouch],
      [6, pose(crouch, { aF: [1.5, 0.05], lean: 0.6 })],
      [10, pose(crouch, { aF: [1.5, 0.05], lean: 0.6 })],
      [21, crouch],
    ],
  },
  shin: {
    crouch: true,
    startup: 11, active: 4, recovery: 22,
    damage: 10, level: 'low', hitstun: 21, blockstun: 12, pushHit: 3, pushBlock: 7, hitstop: 5,
    launch: { vy: 6, kx: 2.5 },
    hit: { seg: ['kneeF', 'footF'], pad: 14 },
    keys: [
      [0, crouch],
      [9, pose(crouch, { lF: [0.6, 1.5], lean: 0.6 })],
      [11, pose(crouch, { lF: [1.2, -0.1], lean: 0.75 })],
      [15, pose(crouch, { lF: [1.2, -0.1], lean: 0.75 })],
      [37, crouch],
    ],
  },
  splash: { // air: both fists overhead, comes down on people
    air: true,
    startup: 5, active: 16, recovery: 9,
    damage: 11, level: 'mid', hitstun: 18, blockstun: 10, pushHit: 4, pushBlock: 5, hitstop: 5,
    airBoost: { vx: 2, vy: -3 },
    hit: { seg: ['elbowF', 'handF'], pad: 20 },
    keys: [
      [0, jump],
      [5, pose(jump, { aF: [2.4, 0.2], aB: [2.1, 0.3], lean: 0.3 })],
      [30, pose(jump, { aF: [2.4, 0.2], aB: [2.1, 0.3], lean: 0.3 })],
    ],
  },
  haymaker: {
    startup: 26, active: 4, recovery: 30,
    damage: 22, level: 'mid', hitstun: 34, blockstun: 16, pushHit: 6, pushBlock: 10, hitstop: 10, heavy: true,
    launch: { vy: 12, kx: 5 },
    hit: { seg: ['elbowF', 'handF'], pad: 20 },
    advance: { from: 14, to: 26, speed: 2.5 },
    keys: [
      [0, idle],
      [14, pose(idle, { aF: [-0.9, 0.3], lean: -0.35, lF: [0.5, 0.5] })],
      [25, pose(idle, { aF: [-0.9, 0.3], lean: -0.35, lF: [0.5, 0.5] })],
      [26, pose(idle, { aF: [1.6, 0.05], lean: 0.4 })],
      [30, pose(idle, { aF: [1.6, 0.05], lean: 0.4 })],
      [60, idle],
    ],
  },
  hug: { // forward + special: command grab. Unblockable, loses to anything faster, whiffs on airborne targets
    startup: 14, active: 3, recovery: 28,
    damage: 18, level: 'throw', grab: true, hitstun: 0, blockstun: 0, pushHit: 0, pushBlock: 0, hitstop: 8, heavy: true,
    launch: { vy: 8, kx: 2.5 },
    hit: { seg: ['neck', 'handF'], pad: 24 },
    advance: { from: 8, to: 14, speed: 2 },
    keys: [
      [0, idle],
      [8, pose(idle, { aF: [1.2, 0.3], aB: [1.2, 0.3], lean: 0.25 })],
      [13, pose(idle, { aF: [1.55, 0.05], aB: [1.55, 0.05], lean: 0.35 })],
      [17, pose(idle, { aF: [1.55, 0.05], aB: [1.55, 0.05], lean: 0.35 })],
      [45, idle],
    ],
  },
  quake: { // down + special: wide low stomp
    startup: 20, active: 4, recovery: 26,
    damage: 11, level: 'low', hitstun: 24, blockstun: 12, pushHit: 3, pushBlock: 8, hitstop: 7,
    launch: { vy: 8, kx: 2 },
    hit: { seg: ['kneeF', 'footF'], pad: 34 },
    keys: [
      [0, idle],
      [12, pose(idle, { lF: [1.2, 1.8], aF: [1.0, 1.0], lean: -0.1 })],
      [19, pose(idle, { lF: [1.2, 1.8], aF: [1.0, 1.0], lean: -0.1 })],
      [20, pose(idle, { lF: [0.8, 0.05], lean: 0.25, aF: [0.6, 1.2] })],
      [24, pose(idle, { lF: [0.8, 0.05], lean: 0.25, aF: [0.6, 1.2] })],
      [50, idle],
    ],
  },
};

// ---------- CRANE: fast and fragile, multi-hits and darts ----------

const mid3 = { level: 'mid', hitstun: 14, blockstun: 8, pushHit: 1.5, pushBlock: 3, hitstop: 3 };

const crane = {
  flick: {
    startup: 4, active: 2, recovery: 8,
    damage: 4, level: 'high', hitstun: 12, blockstun: 6, pushHit: 1.5, pushBlock: 3, hitstop: 3,
    hit: { seg: ['elbowF', 'handF'], pad: 10 },
    keys: [
      [0, pose(idle, { aF: [0.5, 2.3] })],
      [3, pose(idle, { aF: [1.55, 0.05], lean: 0.18 })],
      [6, pose(idle, { aF: [1.55, 0.05], lean: 0.18 })],
      [14, idle],
    ],
  },
  whip: {
    startup: 7, active: 4, recovery: 12,
    damage: 8, level: 'mid', hitstun: 17, blockstun: 8, pushHit: 4, pushBlock: 5.5, hitstop: 4,
    hit: { seg: ['kneeF', 'footF'], pad: 12 },
    advance: { from: 3, to: 7, speed: 2.2 },
    keys: [
      [0, idle],
      [3, pose(idle, { lF: [0.9, 2.0], lean: -0.1 })],
      [6, pose(idle, { lF: [1.6, 0.05], lean: -0.35, aF: [0.2, 2.4] })],
      [11, pose(idle, { lF: [1.6, 0.05], lean: -0.35, aF: [0.2, 2.4] })],
      [23, idle],
    ],
  },
  lowFlick: {
    crouch: true,
    startup: 5, active: 2, recovery: 9,
    damage: 4, level: 'mid', hitstun: 12, blockstun: 6, pushHit: 1.5, pushBlock: 3, hitstop: 3,
    hit: { seg: ['elbowF', 'handF'], pad: 10 },
    keys: [
      [0, crouch],
      [4, pose(crouch, { aF: [1.5, 0.05], lean: 0.6 })],
      [7, pose(crouch, { aF: [1.5, 0.05], lean: 0.6 })],
      [16, crouch],
    ],
  },
  heel: {
    crouch: true,
    startup: 9, active: 4, recovery: 18,
    damage: 7, level: 'low', hitstun: 18, blockstun: 10, pushHit: 3, pushBlock: 6, hitstop: 4,
    launch: { vy: 6, kx: 3 },
    hit: { seg: ['kneeF', 'footF'], pad: 12 },
    keys: [
      [0, crouch],
      [6, pose(crouch, { lF: [0.6, 1.5], lean: 0.6 })],
      [8, pose(crouch, { lF: [1.25, -0.1], lean: 0.75 })],
      [13, pose(crouch, { lF: [1.25, -0.1], lean: 0.75 })],
      [31, crouch],
    ],
  },
  dive: { // air: plunging kick, steep and fast
    air: true,
    startup: 3, active: 22, recovery: 6,
    damage: 9, level: 'mid', hitstun: 17, blockstun: 9, pushHit: 4, pushBlock: 5, hitstop: 4,
    airBoost: { vx: 5, vy: -8 },
    hit: { seg: ['kneeF', 'footF'], pad: 13 },
    keys: [
      [0, jump],
      [3, pose(jump, { lF: [1.0, 0.15], lean: -0.5, aF: [2.0, 0.3] })],
      [31, pose(jump, { lF: [1.0, 0.15], lean: -0.5, aF: [2.0, 0.3] })],
    ],
  },
  spin: { // special: three-hit spinning kick, last hit launches
    hits: [
      { ...mid3, startup: 8, active: 2, damage: 5, hit: { seg: ['kneeF', 'footF'], pad: 13 } },
      { ...mid3, startup: 12, active: 2, damage: 5, hit: { seg: ['kneeB', 'footB'], pad: 13 } },
      { ...mid3, startup: 16, active: 2, damage: 6, hitstop: 6, launch: { vy: 9, kx: 3 }, hit: { seg: ['kneeF', 'footF'], pad: 13 } },
    ],
    recovery: 20,
    advance: { from: 4, to: 16, speed: 1.2 },
    keys: [
      [0, idle],
      [6, pose(idle, { lF: [1.2, 0.8], lean: -0.2 })],
      [8, pose(idle, { lF: [1.55, 0.05], lean: -0.3, aF: [0.2, 2.4] })],
      [10, pose(idle, { lF: [1.55, 0.05], lean: -0.3, aF: [0.2, 2.4] })],
      [11, pose(idle, { lF: [0.2, 0.3], lB: [1.55, 0.05], lean: -0.3, aF: [2.0, 0.3] })],
      [13, pose(idle, { lF: [0.2, 0.3], lB: [1.55, 0.05], lean: -0.3, aF: [2.0, 0.3] })],
      [15, pose(idle, { lF: [1.55, 0.05], lB: [0.0, 0.3], lean: -0.3, aF: [0.2, 2.4] })],
      [17, pose(idle, { lF: [1.55, 0.05], lB: [0.0, 0.3], lean: -0.3, aF: [0.2, 2.4] })],
      [38, idle],
    ],
  },
  lunge: { // forward + special: long dashing kick. Big reach, very punishable if blocked or missed
    startup: 8, active: 8, recovery: 18,
    damage: 10, level: 'mid', hitstun: 18, blockstun: 12, pushHit: 5, pushBlock: 6, hitstop: 5,
    hit: { seg: ['kneeF', 'footF'], pad: 13 },
    advance: { from: 4, to: 16, speed: 8.5 },
    keys: [
      [0, idle],
      [6, pose(idle, { lF: [1.0, 1.2], lean: -0.3 })],
      [8, pose(idle, { lF: [1.5, 0.05], lean: -0.55, aF: [0.3, 2.2], lB: [-0.5, 0.6] })],
      [16, pose(idle, { lF: [1.5, 0.05], lean: -0.55, aF: [0.3, 2.2], lB: [-0.5, 0.6] })],
      [34, idle],
    ],
  },
  dart: { // down + special: throws a feather dart across the screen
    total: 32,
    spawn: {
      frame: 12, joint: 'handF', vx: 10, life: 70, r: 11,
      damage: 6, level: 'mid', hitstun: 16, blockstun: 8, pushHit: 3, pushBlock: 4, hitstop: 3,
    },
    keys: [
      [0, idle],
      [8, pose(idle, { aF: [0.2, 2.5], lean: -0.1 })],
      [11, pose(idle, { aF: [1.55, 0.05], lean: 0.15 })],
      [16, pose(idle, { aF: [1.55, 0.05], lean: 0.15 })],
      [32, idle],
    ],
  },
};

/** `cooldowns` (seconds) marks which moves are specials. Using one starts a cooldown shared by all of a fighter's specials. */
const build = (raw, cooldowns = {}) =>
  Object.fromEntries(
    Object.entries(raw).map(([name, m]) => [name, defineMove(name, cooldowns[name] ? { ...m, cooldown: Math.round(cooldowns[name] * 60) } : m)]),
  );

/** Per-character data. `stats` drive the sim, `look` drives the renderer. */
export const CHARACTERS = {
  ronin: {
    id: 'ronin',
    stats: { hp: 100, walkF: 4.2, walkB: 3.4, jumpV: 17, jumpVx: 4.6, push: 26, body: 22 },
    look: { scale: 1, legScale: 1, thick: 1, gear: 'band' },
    inputs: { P: 'jab', K: 'kick', S: 'special', fS: 'rush', dP: 'crouchJab', dK: 'sweep', dS: 'rising', aP: 'jumpKick', aK: 'jumpKick' },
    moves: build(ronin, { special: 4, rush: 3.5, rising: 3.5 }),
  },
  ox: {
    id: 'ox',
    stats: { hp: 120, walkF: 3.0, walkB: 2.4, jumpV: 15.5, jumpVx: 3.3, push: 31, body: 29 },
    look: { scale: 1.12, legScale: 0.92, thick: 1.55, gear: 'horns' },
    inputs: { P: 'hook', K: 'stomp', S: 'haymaker', fS: 'hug', dP: 'gut', dK: 'shin', dS: 'quake', aP: 'splash', aK: 'splash' },
    moves: build(ox, { haymaker: 5, hug: 6, quake: 4.5 }),
  },
  crane: {
    id: 'crane',
    stats: { hp: 90, walkF: 5.3, walkB: 4.5, jumpV: 18.5, jumpVx: 5.6, push: 23, body: 19 },
    look: { scale: 0.96, legScale: 1.16, thick: 0.8, gear: 'crest' },
    inputs: { P: 'flick', K: 'whip', S: 'spin', fS: 'lunge', dP: 'lowFlick', dK: 'heel', dS: 'dart', aP: 'dive', aK: 'dive' },
    moves: build(crane, { spin: 4.5, lunge: 4, dart: 2.5 }),
  },
};

for (const r of ROSTER) CHARACTERS[r.id].name = r.name;

/** Roster order is the pick index used on phones and in snapshots. */
export const ROSTER_IDS = ROSTER.map((r) => r.id);
export const characterAt = (i) => CHARACTERS[ROSTER_IDS[((i % ROSTER_IDS.length) + ROSTER_IDS.length) % ROSTER_IDS.length]];

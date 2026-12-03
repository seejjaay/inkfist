import test from 'node:test';
import assert from 'node:assert/strict';
import { Match, ROUND_FRAMES } from '../public/game/match.js';
import { CHARACTERS } from '../public/game/characters.js';
import { BTN } from '../public/shared/protocol.js';

const { UP, DOWN, LEFT, RIGHT, P, K, B, S, H } = BTN;
const MOVES = CHARACTERS.ronin.moves;

/** Match in the fight phase, fighters `gap` apart and centred. */
function setup(gap = 80) {
  const m = new Match();
  m.start();
  while (m.phase !== 'fight') m.step([0, 0]);
  m.fighters[0].x = -gap / 2;
  m.fighters[1].x = gap / 2;
  for (const f of m.fighters) f.refresh(true);
  return m;
}
const run = (m, n, i0 = 0, i1 = 0) => { for (let i = 0; i < n; i++) m.step([i0, i1]); };
/** Press once (one frame), then release. */
function tap(m, bits, i1 = 0) { m.step([bits, i1]); }

test('jab only hits on its active frames', () => {
  const m = setup();
  const { startup } = MOVES.jab;
  tap(m, P);
  run(m, startup - 1);
  assert.equal(m.fighters[1].hp, 100, 'no damage during startup');
  run(m, 1);
  assert.ok(m.fighters[1].hp < 100, 'hit lands on the first active frame');
  assert.equal(m.fighters[1].state, 'hitstun');
});

test('jab whiffs out of range', () => {
  const m = setup(400);
  tap(m, P);
  run(m, 30);
  assert.equal(m.fighters[1].hp, 100);
});

test('one attack hits once', () => {
  const m = setup();
  tap(m, P);
  run(m, 40);
  assert.equal(m.fighters[1].hp, 100 - MOVES.jab.damage);
});

test('standing block negates a mid/high hit and enters blockstun', () => {
  const m = setup();
  tap(m, P, B);
  run(m, MOVES.jab.startup, 0, B);
  assert.equal(m.fighters[1].hp, 100);
  assert.equal(m.fighters[1].state, 'blockstun');
});

test('kick (mid) beats crouch-block, loses to standing block', () => {
  let m = setup();
  tap(m, K, B | DOWN);
  run(m, MOVES.kick.startup + 1, 0, B | DOWN);
  assert.ok(m.fighters[1].hp < 100, 'crouch-block does not stop mids');

  m = setup();
  tap(m, K, B);
  run(m, MOVES.kick.startup + 1, 0, B);
  assert.equal(m.fighters[1].hp, 100);
});

test('sweep (low) beats standing block, loses to crouch-block', () => {
  let m = setup();
  tap(m, K | DOWN, B);
  run(m, MOVES.sweep.startup + 2, DOWN, B);
  assert.ok(m.fighters[1].hp < 100, 'standing block does not stop lows');

  m = setup();
  tap(m, K | DOWN, B | DOWN);
  run(m, MOVES.sweep.startup + 2, DOWN, B | DOWN);
  assert.equal(m.fighters[1].hp, 100);
});

test('high attacks whiff on a crouching target', () => {
  const m = setup();
  tap(m, P, DOWN);
  run(m, 30, 0, DOWN);
  assert.equal(m.fighters[1].hp, 100);
});

test('hit-stop freezes the round timer', () => {
  const m = setup();
  tap(m, P);
  run(m, MOVES.jab.startup);
  assert.ok(m.hitstop > 0);
  const t = m.timer;
  m.step([0, 0]);
  assert.equal(m.timer, t);
});

test('timeout awards the round to the fighter with more health', () => {
  const m = setup();
  m.fighters[0].hp = 50;
  m.fighters[1].hp = 20;
  m.timer = 1;
  m.step([0, 0]);
  assert.equal(m.phase, 'roundEnd');
  assert.deepEqual(m.wins, [1, 0]);
});

test('equal health at timeout is a draw: both score', () => {
  const m = setup();
  m.timer = 1;
  m.step([0, 0]);
  assert.deepEqual(m.wins, [1, 1]);
  assert.equal(m.roundWinner, null);
});

test('KO ends the round, two round wins end the match', () => {
  const m = setup();
  for (let round = 0; round < 2; round++) {
    m.fighters[0].x = -40;
    m.fighters[1].x = 40;
    m.fighters[1].hp = 1;
    tap(m, P);
    run(m, MOVES.jab.startup);
    assert.equal(m.phase, 'roundEnd');
    assert.equal(m.fighters[1].state, 'ko');
    if (round === 0) {
      while (m.phase !== 'fight') m.step([0, 0]);
      assert.equal(m.roundNo, 2);
      assert.equal(m.fighters[1].hp, 100, 'health resets between rounds');
    }
  }
  assert.equal(m.matchWinner, 0);
  while (m.phase !== 'matchEnd') m.step([0, 0]);
  m.start();
  assert.deepEqual(m.wins, [0, 0]);
  assert.equal(m.matchWinner, null);
});

test('launched and downed fighters cannot be juggled', () => {
  const m = setup();
  tap(m, S);
  run(m, MOVES.special.startup);
  assert.equal(m.fighters[1].state, 'launched');
  const hp = m.fighters[1].hp;
  tap(m, P);
  run(m, 20);
  assert.equal(m.fighters[1].hp, hp);
});

test('fighters face each other and cannot overlap on the ground', () => {
  const m = setup(200);
  run(m, 120, RIGHT, LEFT);
  const [a, b] = m.fighters;
  assert.ok(b.x - a.x >= 51, `gap ${b.x - a.x}`);
  assert.equal(a.facing, 1);
  assert.equal(b.facing, -1);
});

test('jump arcs up and lands', () => {
  const m = setup();
  m.step([UP, 0]);
  run(m, 10);
  assert.ok(m.fighters[0].y > 50);
  run(m, 60);
  assert.equal(m.fighters[0].y, 0);
  assert.equal(m.fighters[0].state, 'ground');
});

test('paused match does not advance', () => {
  const m = setup();
  m.paused = true;
  const t = m.timer;
  run(m, 10);
  assert.equal(m.timer, t);
  assert.ok(ROUND_FRAMES >= t);
});

test('crouch-walk moves at half walk speed and stays crouched', () => {
  const m = setup(400);
  const f = m.fighters[0];
  const x0 = f.x;
  run(m, 10, DOWN | RIGHT);
  assert.ok(f.crouching, 'still crouching while moving');
  assert.ok(Math.abs(f.x - x0 - 10 * f.char.stats.walkF * 0.5) < 1e-9, 'forward at half speed');
});

test('crouch-block does not move', () => {
  const m = setup(400);
  const f = m.fighters[0];
  const x0 = f.x;
  run(m, 10, DOWN | RIGHT | B);
  assert.equal(f.x, x0);
});

// ---------- heal ----------
import { CFG } from '../public/game/fighter.js';

test('heal restores HEAL_HP over HEAL_FRAMES while standing still', () => {
  const m = setup(400);
  const f = m.fighters[0];
  f.hp = 50;
  tap(m, H);
  assert.equal(f.state, 'heal');
  run(m, CFG.HEAL_FRAMES + 5);
  assert.equal(f.hp, 50 + CFG.HEAL_HP);
  assert.equal(f.state, 'ground');
});

test('getting hit stops the heal', () => {
  const m = setup(80);
  const f = m.fighters[0];
  f.hp = 50;
  tap(m, H);
  run(m, 30);
  const before = f.hp;
  tap(m, 0, P);
  run(m, MOVES.jab.startup + 1);
  assert.notEqual(f.state, 'heal');
  assert.ok(f.hp < before, 'took the hit');
  const after = f.hp;
  run(m, CFG.HEAL_FRAMES);
  assert.equal(f.hp, after, 'no more healing after the hit');
});

test('moving cancels the heal', () => {
  const m = setup(400);
  const f = m.fighters[0];
  f.hp = 50;
  tap(m, H);
  run(m, 24);
  run(m, 1, LEFT);
  assert.notEqual(f.state, 'heal');
  const hp = f.hp;
  run(m, 60);
  assert.equal(f.hp, hp);
});

test('heal has a cooldown from the press', () => {
  const m = setup(400);
  const f = m.fighters[0];
  f.hp = 30;
  tap(m, H);
  run(m, 10, LEFT); // cancel early; the cooldown still runs
  const hp = f.hp;
  tap(m, H);
  assert.notEqual(f.state, 'heal', 'still cooling down');
  assert.equal(f.hp, hp);
  run(m, CFG.HEAL_CD);
  tap(m, H);
  assert.equal(f.state, 'heal', 'ready again after the cooldown');
});

test('heal does nothing at full HP', () => {
  const m = setup(400);
  const f = m.fighters[0];
  tap(m, H);
  assert.equal(f.state, 'ground');
  assert.equal(f.healCd, 0);
});

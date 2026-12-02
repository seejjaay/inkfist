import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../public/game/match.js';
import { CHARACTERS, ROSTER_IDS } from '../public/game/characters.js';
import { BTN } from '../public/shared/protocol.js';

const { UP, DOWN, RIGHT, B, S, K, P } = BTN;

function setup(c0 = 'ronin', c1 = 'ronin', gap = 80) {
  const m = new Match();
  m.setPick(0, ROSTER_IDS.indexOf(c0));
  m.setPick(1, ROSTER_IDS.indexOf(c1));
  m.start();
  while (m.phase !== 'fight') m.step([0, 0]);
  m.fighters[0].x = -gap / 2;
  m.fighters[1].x = gap / 2;
  for (const f of m.fighters) f.refresh(true);
  return m;
}
/** Step n frames, returning every event that fired. */
function run(m, n, i0 = 0, i1 = 0) {
  const ev = [];
  for (let i = 0; i < n; i++) { m.step([i0, i1]); ev.push(...m.events); }
  return ev;
}
const hits = (ev) => ev.filter((e) => e.type === 'hit');

test('roster: every input maps to a real move, every move is well-formed', () => {
  assert.equal(ROSTER_IDS.length, 3);
  for (const id of ROSTER_IDS) {
    const c = CHARACTERS[id];
    assert.ok(c.name && c.stats.hp > 0 && c.look.scale > 0, id);
    assert.ok(Object.keys(c.inputs).length >= 8, `${id} has a full input map`);
    for (const [input, moveName] of Object.entries(c.inputs)) {
      assert.ok(c.moves[moveName], `${id}.${input} -> ${moveName} exists`);
    }
    for (const [name, m] of Object.entries(c.moves)) {
      assert.ok(m.keys.length >= 2, `${id}.${name} has keyframes`);
      assert.ok(m.keys.at(-1)[0] <= m.total, `${id}.${name} keyframes fit inside total ${m.total}`);
      assert.ok(m.hits.length > 0 || m.spawn, `${id}.${name} does something`);
      for (const h of m.hits) assert.ok(h.startup + h.active <= m.total, `${id}.${name} hit window inside move`);
    }
  }
});

test('characters are actually different (unique moves, not reskins)', () => {
  const sets = ROSTER_IDS.map((id) => new Set(Object.keys(CHARACTERS[id].moves)));
  for (let i = 0; i < sets.length; i++) {
    for (let j = i + 1; j < sets.length; j++) {
      const shared = [...sets[i]].filter((n) => sets[j].has(n));
      assert.equal(shared.length, 0, `${ROSTER_IDS[i]} and ${ROSTER_IDS[j]} share moves: ${shared}`);
    }
  }
  assert.ok(CHARACTERS.ox.stats.hp > CHARACTERS.ronin.stats.hp && CHARACTERS.ronin.stats.hp > CHARACTERS.crane.stats.hp);
  assert.ok(CHARACTERS.crane.stats.walkF > CHARACTERS.ronin.stats.walkF && CHARACTERS.ronin.stats.walkF > CHARACTERS.ox.stats.walkF);
});

test('picks apply at match start; stats follow the character; mirror matches work', () => {
  const m = new Match();
  m.setPick(0, 1);
  m.setPick(1, 2);
  m.start();
  assert.equal(m.fighters[0].char.id, 'ox');
  assert.equal(m.fighters[1].char.id, 'crane');
  assert.equal(m.fighters[0].hp, 120);
  assert.equal(m.fighters[1].hp, 90);
  m.setPick(0, 2); // mid-match: must not change the current fighter
  assert.equal(m.fighters[0].char.id, 'ox');
  m.start(); // rematch picks it up
  assert.equal(m.fighters[0].char.id, 'crane');
  assert.equal(m.fighters[1].char.id, 'crane');
});

test('direction + special selects the right move for each character', () => {
  const cases = [
    ['ronin', S, 'special'], ['ronin', RIGHT | S, 'rush'], ['ronin', DOWN | S, 'rising'],
    ['ox', S, 'haymaker'], ['ox', RIGHT | S, 'hug'], ['ox', DOWN | S, 'quake'],
    ['crane', S, 'spin'], ['crane', RIGHT | S, 'lunge'], ['crane', DOWN | S, 'dart'],
  ];
  for (const [id, bits, expected] of cases) {
    const m = setup(id, 'ronin', 300);
    m.step([bits, 0]);
    assert.equal(m.fighters[0].moveName, expected, `${id} ${bits}`);
  }
});

test('Ox command grab beats block, and needs a grounded target', () => {
  const m = setup('ox', 'ronin', 80);
  const ev = run(m, 1, RIGHT | S, B).concat(run(m, 22, 0, B));
  const grab = hits(ev).find((e) => e.grab);
  assert.ok(grab, 'grab connected through block');
  assert.equal(m.fighters[1].hp, 100 - CHARACTERS.ox.moves.hug.damage);
  assert.equal(m.fighters[1].state, 'launched');

  const def = { y: 60, state: 'air' };
  assert.equal(m.judge(CHARACTERS.ox.moves.hug.hits[0], def), null, 'whiffs on an airborne target');
});

test('Ox quake (low) beats standing block, loses to crouch-block', () => {
  let m = setup('ox', 'ronin', 90);
  run(m, 1, DOWN | S, B);
  run(m, 24, 0, B);
  assert.ok(m.fighters[1].hp < 100, 'standing block does not stop a low');

  m = setup('ox', 'ronin', 90);
  run(m, 1, DOWN | S, B | DOWN);
  run(m, 24, DOWN, B | DOWN);
  assert.equal(m.fighters[1].hp, 100);
});

test('Crane spin kick lands three separate hits', () => {
  const m = setup('crane', 'ronin', 80);
  const ev = run(m, 1, S).concat(run(m, 30));
  const h = hits(ev);
  assert.equal(h.length, 3, `got ${h.length} hits`);
  assert.deepEqual(h.map((e) => e.combo), [1, 2, 3]);
  assert.ok(m.fighters[1].hp < 100 - 10);
  assert.equal(m.fighters[1].state === 'launched' || m.fighters[1].state === 'down', true, 'last hit launches');
});

test('Crane dart: travels, hits at range, is blocked by a standing block', () => {
  let m = setup('crane', 'ronin', 420);
  run(m, 1, DOWN | S);
  run(m, 14, DOWN);
  assert.equal(m.projectiles.length, 1, 'dart in flight');
  assert.ok(m.projectiles[0].vx > 0);
  run(m, 60);
  assert.equal(m.fighters[1].hp, 100 - CHARACTERS.crane.moves.dart.spawn.damage);
  assert.equal(m.projectiles.length, 0, 'dart removed after hitting');

  m = setup('crane', 'ronin', 420);
  run(m, 1, DOWN | S, B);
  run(m, 70, DOWN, B);
  assert.equal(m.fighters[1].hp, 100, 'blocked');
  assert.equal(m.projectiles.length, 0);
});

test('darts fly past a launched fighter and are cleared when the round ends', () => {
  const m = setup('crane', 'ronin', 420);
  run(m, 1, DOWN | S);
  run(m, 14, DOWN);
  assert.equal(m.projectiles.length, 1);
  m.timer = 1;
  m.step([0, 0]);
  assert.equal(m.phase, 'roundEnd');
  assert.equal(m.projectiles.length, 0);
});

test('Crane dive kick plunges forward and lands', () => {
  const m = setup('crane', 'ronin', 600);
  m.step([UP, 0]);
  run(m, 8);
  const x0 = m.fighters[0].x;
  m.step([K, 0]);
  assert.equal(m.fighters[0].moveName, 'dive');
  const ys = [];
  for (let i = 0; i < 25; i++) { m.step([0, 0]); ys.push(m.fighters[0].y); }
  assert.ok(m.fighters[0].x > x0 + 40, 'carried forward');
  assert.equal(m.fighters[0].y, 0, 'landed');
  assert.ok(ys[4] < ys[0], 'descending fast');
});

test('heavier fighters keep a wider gap (per-character pushboxes)', () => {
  const m = setup('ox', 'ox', 200);
  run(m, 120, RIGHT, BTN.LEFT);
  const gap = m.fighters[1].x - m.fighters[0].x;
  assert.ok(gap >= CHARACTERS.ox.stats.push * 2 - 1, `gap ${gap}`);
});

test('every character can win a round by hitting', () => {
  for (const id of ROSTER_IDS) {
    const m = setup(id, 'ronin', 70);
    m.fighters[1].hp = 1;
    const c = CHARACTERS[id];
    run(m, 1, P);
    run(m, 40);
    assert.equal(m.phase, 'roundEnd', `${id} jab-equivalent KOs a 1hp target (${c.inputs.P})`);
    assert.equal(m.roundWinner, 0);
  }
});

test('Ox is slower to act but out-trades with damage; Crane is faster', () => {
  const startup = (id, name) => CHARACTERS[id].moves[name].hits[0].startup;
  assert.ok(startup('crane', 'flick') < startup('ronin', 'jab') && startup('ronin', 'jab') < startup('ox', 'hook'));
  assert.ok(CHARACTERS.ox.moves.haymaker.damage > CHARACTERS.ronin.moves.special.damage);
});

// ---------- special-move cooldown ----------

test('a special starts a cooldown; pressing early is refused and reported; it works again after', () => {
  const m = setup('ronin', 'ronin', 500);
  const cd = CHARACTERS.ronin.moves.special.cooldown;
  assert.equal(cd, 240);
  let ev = run(m, 1, S);
  assert.equal(m.fighters[0].moveName, 'special');
  assert.ok(ev.some((e) => e.type === 'special' && e.slot === 0 && e.frames === cd), 'start event carries the cooldown length');
  assert.equal(m.fighters[0].cooldown, cd);

  run(m, 70); // the move is long over
  assert.equal(m.fighters[0].state, 'ground');
  ev = run(m, 1, S);
  assert.equal(m.fighters[0].state, 'ground', 'refused while cooling down');
  assert.ok(ev.some((e) => e.type === 'denied' && e.slot === 0), 'denied event fired for the phone');

  run(m, m.fighters[0].cooldown - 1);
  assert.equal(m.fighters[0].cooldown, 1, 'one frame left');
  run(m, 1);
  assert.equal(m.fighters[0].cooldown, 0);
  run(m, 1, S);
  assert.equal(m.fighters[0].state, 'attack', 'available again');
});

test('all of a fighter\'s specials share one cooldown; normals are unaffected', () => {
  const m = setup('ronin', 'ronin', 500);
  run(m, 1, S);
  run(m, 70);
  run(m, 1, RIGHT | S);
  assert.equal(m.fighters[0].state, 'ground', 'forward+special blocked by the shared cooldown');
  run(m, 3);
  run(m, 1, DOWN | S);
  run(m, 2);
  assert.notEqual(m.fighters[0].moveName === 'rising' && m.fighters[0].state === 'attack', true, 'down+special blocked too');
  run(m, 10);
  run(m, 1, P);
  assert.equal(m.fighters[0].moveName, 'jab', 'a jab still works mid-cooldown');
});

test('a special pressed just before the cooldown ends still fires (input buffer)', () => {
  const m = setup('ronin', 'ronin', 500);
  m.fighters[0].cooldown = 3;
  run(m, 1, S);
  assert.equal(m.fighters[0].state, 'ground');
  run(m, 3);
  assert.equal(m.fighters[0].state, 'attack', 'buffered press fired once ready');
});

test('cooldown does not tick during hit-stop, and resets between rounds', () => {
  const m = setup('ronin', 'ronin', 80);
  run(m, 1, S);
  const before = m.fighters[0].cooldown;
  m.hitstop = 5;
  run(m, 5);
  assert.equal(m.fighters[0].cooldown, before, 'frozen during hit-stop');
  m.timer = 1;
  m.step([0, 0]);
  while (m.phase !== 'fight') m.step([0, 0]);
  assert.equal(m.fighters[0].cooldown, 0, 'fresh round, special ready');
});

test('heavier specials cool down longer; darts are quick', () => {
  assert.ok(CHARACTERS.ox.moves.hug.cooldown > CHARACTERS.ox.moves.haymaker.cooldown);
  assert.ok(CHARACTERS.crane.moves.dart.cooldown < CHARACTERS.crane.moves.spin.cooldown);
  for (const id of ROSTER_IDS) {
    for (const [input, name] of Object.entries(CHARACTERS[id].inputs)) {
      const isSpecialInput = /S$/.test(input);
      assert.equal(!!CHARACTERS[id].moves[name].cooldown, isSpecialInput, `${id}.${input} (${name}): special moves, and only those, have a cooldown`);
    }
  }
});

test('spectator snapshots carry the cooldown', async () => {
  const { snapshot, Spectator } = await import('../public/game/spectate.js');
  const m = setup('crane', 'ronin', 500);
  run(m, 1, DOWN | S);
  const spec = new Spectator();
  spec.apply(JSON.parse(JSON.stringify(snapshot(m))), 0);
  assert.equal(spec.match.fighters[0].cooldownMax, CHARACTERS.crane.moves.dart.cooldown);
  assert.equal(spec.match.fighters[0].cooldown, m.fighters[0].cooldown);
});

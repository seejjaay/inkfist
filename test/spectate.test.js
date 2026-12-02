import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../public/game/match.js';
import { snapshot, Spectator } from '../public/game/spectate.js';
import { BTN } from '../public/shared/protocol.js';

function fightingMatch() {
  const m = new Match();
  m.start();
  while (m.phase !== 'fight') m.step([0, 0]);
  m.fighters[0].x = -40;
  m.fighters[1].x = 40;
  return m;
}

test('snapshot survives JSON and stays small enough for the relay (4 KB cap)', () => {
  const m = fightingMatch();
  m.step([BTN.P, 0]);
  const json = JSON.stringify({ t: 'snap', d: snapshot(m, { ev: [{ type: 'hit', x: 1.234, y: 2, dmg: 6 }] }) });
  assert.ok(json.length < 1200, `snapshot is ${json.length} bytes`);
});

test('spectator reproduces the same drawn skeleton as the authoritative sim', () => {
  const m = fightingMatch();
  const spec = new Spectator();
  // run a little fight, snapshot every other frame like the display does (~30 Hz)
  for (let i = 0; i < 90; i++) {
    m.step([i % 20 === 0 ? BTN.P : BTN.RIGHT, i % 30 === 0 ? BTN.K : 0]);
    if (i % 2 === 0) spec.apply(JSON.parse(JSON.stringify(snapshot(m))), i);
  }
  spec.apply(JSON.parse(JSON.stringify(snapshot(m))), 100);
  for (let i = 0; i < 20; i++) spec.tick(100); // let the easing settle
  m.fighters.forEach((f, i) => {
    const g = spec.match.fighters[i];
    for (const joint of ['head', 'handF', 'footF', 'footB']) {
      assert.ok(Math.abs(f.joints[joint].x - g.joints[joint].x) < 1.5, `fighter ${i} ${joint}.x`);
      assert.ok(Math.abs(f.joints[joint].y - g.joints[joint].y) < 1.5, `fighter ${i} ${joint}.y`);
    }
    assert.equal(g.hp, f.hp);
    assert.equal(g.state, f.state);
  });
  assert.equal(spec.match.phase, m.phase);
  assert.deepEqual(spec.match.wins, m.wins);
  assert.equal(spec.match.timer, m.timer);
});

test('spectator hands back the events it was sent', () => {
  const m = fightingMatch();
  const spec = new Spectator();
  const ev = spec.apply(JSON.parse(JSON.stringify(snapshot(m, { ev: [{ type: 'block', slot: 1, x: 5, y: 9 }] }))), 0);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].type, 'block');
});

test('tick before any snapshot is a no-op', () => {
  const spec = new Spectator();
  spec.tick(0);
  assert.equal(spec.got, false);
});

test('spectator sees the right characters and in-flight projectiles', async () => {
  const { ROSTER_IDS } = await import('../public/game/characters.js');
  const m = new Match();
  m.setPick(0, ROSTER_IDS.indexOf('ox'));
  m.setPick(1, ROSTER_IDS.indexOf('crane'));
  m.start();
  while (m.phase !== 'fight') m.step([0, 0]);
  m.fighters[0].x = -300;
  m.fighters[1].x = 300;
  m.step([0, BTN.DOWN | BTN.S]);
  for (let i = 0; i < 16; i++) m.step([0, BTN.DOWN]);
  assert.equal(m.projectiles.length, 1);

  const spec = new Spectator();
  spec.apply(JSON.parse(JSON.stringify(snapshot(m))), 0);
  spec.tick(0);
  assert.equal(spec.match.fighters[0].char.id, 'ox');
  assert.equal(spec.match.fighters[1].char.id, 'crane');
  assert.equal(spec.match.projectiles.length, 1);
  assert.equal(spec.match.projectiles[0].owner, 1);
  assert.equal(Math.sign(spec.match.projectiles[0].vx), Math.sign(m.projectiles[0].vx), 'direction preserved');
  assert.ok(Math.abs(spec.match.projectiles[0].x - m.projectiles[0].x) < 0.2);
});

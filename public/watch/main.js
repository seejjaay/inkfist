// Spectator page: view-only. Rebuilds the fight from the monitor's snapshots and draws it
// with the same renderer, so it looks exactly like the big screen.

import { connect } from '../shared/transport.js';
import { Renderer } from '../game/render.js';
import { Spectator } from '../game/spectate.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

const renderer = new Renderer($('game'));
const spec = new Spectator();
const net = connect({ role: 'watch', room: params.get('room') || '' });

let displayUp = false;
let lastSnapAt = 0;
let room = '';
let dead = false; // room closed / not found / full: final, the per-frame status below must not overwrite it

function note(title, text) {
  $('note-title').textContent = title;
  $('note-text').textContent = text || '';
  $('note').classList.add('show');
}
const hideNote = () => $('note').classList.remove('show');

net.on('watching', ({ room: r, up }) => {
  room = r;
  displayUp = up;
  $('badge-text').textContent = `watching ${r}`;
  if (!up) note('Monitor offline', 'Waiting for the screen to come back…');
});
net.on('display', ({ up }) => {
  displayUp = up;
  if (!up) note('Monitor offline', 'Waiting for the screen to come back…');
});
net.on('closed', () => { dead = true; note('Room closed', 'The monitor made a new room. Ask for the new spectator link.'); });
net.on('noroom', () => { dead = true; note('Room not found', 'Check the spectator link on the monitor.'); });
net.on('full', () => { dead = true; note('Too many spectators', 'This room is at its viewer limit.'); });
net.on('close', () => {
  if (!document.getElementById('note').classList.contains('show')) note('Reconnecting…', 'Hang on, trying again.');
  document.body.classList.remove('live');
});
net.on('open', () => { if (displayUp) hideNote(); });

net.on('snap', ({ d }) => {
  lastSnapAt = performance.now();
  const events = spec.apply(d, lastSnapAt);
  for (const ev of events) renderer.onEvent(ev, spec.match);
  document.body.classList.add('live');
  hideNote();
});

function frame(now) {
  spec.tick(now);
  const m = spec.match;
  const waiting = spec.got && m.phase === 'lobby';
  if (spec.got) {
    renderer.draw(m, { hud: m.phase !== 'lobby', ready: spec.ready, pausedMsg: spec.pausedMsg });
  } else {
    renderer.draw(m, { hud: false });
  }
  if (dead) { requestAnimationFrame(frame); return; }
  if (waiting && displayUp) note('Waiting for the fight', 'Players are still joining…');
  else if (spec.got && displayUp && now - lastSnapAt < 3000) hideNote();
  // No snapshots for a while but the monitor is up: it probably stopped streaming; say so.
  if (spec.got && displayUp && now - lastSnapAt > 3000) note('Waiting for the monitor…', '');
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.inkfistWatch = { spec, renderer };

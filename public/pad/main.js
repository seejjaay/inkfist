// Phone controller. Sends one byte (held-button bitmask) whenever it changes.
// Multi-touch: stick and every button track their own pointers, so you can hold a
// direction and mash attacks at the same time.

import { connect } from '../shared/transport.js';
import { BTN } from '../shared/protocol.js';
import { ROSTER } from '../shared/roster.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const body = document.body;

// Per-tab id so two tabs on one PC can test as two players; survives reloads.
let id = sessionStorage.getItem('kentte-id');
if (!id) {
  id = (crypto.randomUUID?.() || String(Math.random()).slice(2)) + '';
  sessionStorage.setItem('kentte-id', id);
}
if (params.get('id')) id = params.get('id');

const net = connect({ role: 'pad', room: params.get('room') || '', id });

let mask = 0;
let lastSent = -1;

// ---------- fighter picker ----------

let pick = 0;
const cards = ROSTER.map((r, i) => {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'card';
  el.innerHTML = `<b>${r.name}</b><small>${r.blurb}</small>`;
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); choose(i); });
  $('picker').appendChild(el);
  return el;
});
function paintPick() { cards.forEach((c, i) => c.classList.toggle('on', i === pick)); }
function choose(i) {
  pick = ((i % cards.length) + cards.length) % cards.length;
  paintPick();
  net.send({ t: 'pick', c: pick });
  navigator.vibrate?.(8);
}
paintPick();
net.on('pick', ({ c }) => { pick = c; paintPick(); });

function cover(title, text) {
  $('cover-title').textContent = title;
  $('cover-text').textContent = text;
}
function setBlocked(title, text) {
  body.classList.remove('connecting');
  body.classList.add('blocked');
  cover(title, text);
}

// ---------- network events ----------

net.on('open', () => { lastSent = -1; send(true); net.send({ t: 'pick', c: pick }); });
net.on('close', () => {
  if (body.classList.contains('blocked')) return;
  body.classList.add('connecting');
  cover('Reconnecting…', 'Hang on, trying again.');
});
net.on('slot', ({ slot }) => {
  body.classList.remove('connecting', 'blocked', 'p1', 'p2');
  body.classList.add(slot);
  $('who').textContent = slot.toUpperCase();
  $('msg').textContent = '';
});
net.on('closed', () => setBlocked('Room closed', 'The monitor made a new room. Scan its new QR code.'));
net.on('noroom', () => setBlocked('Room not found', 'Scan the QR code on the monitor again.'));
net.on('full', () => setBlocked('Game is full', 'Both player slots are taken.'));
net.on('display', ({ up }) => {
  if (!up) { body.classList.add('connecting'); cover('Monitor offline', 'Waiting for the screen to come back…'); }
  else if (!body.classList.contains('blocked')) body.classList.remove('connecting');
});
net.on('hp', ({ hp, max }) => {
  $('hp').style.transform = `scaleX(${Math.max(0, hp / max)})`;
});
net.on('buzz', ({ ms }) => navigator.vibrate?.(ms)); // Android only; iOS Safari ignores it

// ---------- special + heal cooldowns ----------

/** A button that fills back up while it recharges, pulses when ready, and shakes when denied. */
function cooldownButton(btn, fill) {
  let timer = null;
  const clear = () => {
    clearTimeout(timer);
    btn.classList.remove('cooling');
    fill.style.transition = 'none';
    fill.style.transform = 'scaleY(0)';
  };
  return {
    start(ms) {
      clear();
      if (!ms) return;
      btn.classList.add('cooling');
      fill.style.transform = 'scaleY(1)';
      void fill.offsetWidth; // restart the transition from full
      fill.style.transition = `transform ${ms}ms linear`;
      fill.style.transform = 'scaleY(0)';
      timer = setTimeout(() => {
        btn.classList.remove('cooling');
        btn.classList.remove('ready-pulse');
        void btn.offsetWidth;
        btn.classList.add('ready-pulse');
        navigator.vibrate?.(15);
      }, ms);
    },
    deny() {
      btn.classList.remove('deny');
      void btn.offsetWidth;
      btn.classList.add('deny');
      navigator.vibrate?.([18, 40, 18]);
    },
  };
}
const cooldowns = {
  special: cooldownButton(document.querySelector('.b.special'), $('cdfill')),
  heal: cooldownButton(document.querySelector('.b.heal'), $('healfill')),
};
net.on('cd', ({ ms, what = 'special' }) => cooldowns[what]?.start(ms));
net.on('deny', ({ what = 'special' }) => cooldowns[what]?.deny());
net.on('status', ({ text, mode }) => {
  $('msg').textContent = text || '';
  body.classList.toggle('lobby', mode === 'lobby');
});

// ---------- input state ----------

function send(force) {
  if (!force && mask === lastSent) return;
  if (net.send({ t: 'in', b: mask })) lastSent = mask;
}
function releaseAll() {
  mask = 0;
  stick.pointer = null;
  setKnob(0, 0);
  for (const b of buttons) { b.pointers.clear(); b.el.classList.remove('on'); }
  paintArrows();
  send();
}

// ---------- buttons ----------

const buttons = [...document.querySelectorAll('.b')].map((el) => ({ el, bit: Number(el.dataset.bit), pointers: new Set() }));
const BUTTON_BITS = buttons.reduce((m, b) => m | b.bit, 0);
let fullscreenTried = false;

function tryFullscreen() {
  if (fullscreenTried) return;
  fullscreenTried = true;
  try {
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
      .then(() => screen.orientation?.lock?.('landscape'))
      .catch(() => {});
  } catch { /* unsupported (iOS Safari) */ }
}

function rebuildButtons() {
  let m = 0;
  for (const b of buttons) {
    const on = b.pointers.size > 0;
    b.el.classList.toggle('on', on);
    if (on) m |= b.bit;
  }
  mask = (mask & ~BUTTON_BITS) | m;
  send();
}

// setPointerCapture throws if the pointer is already gone (a quick tap during a janky frame);
// that must not abort the handler halfway and leave state half-set.
function capture(el, id) {
  try { el.setPointerCapture?.(id); } catch { /* pointer already released */ }
}

for (const b of buttons) {
  const down = (e) => {
    e.preventDefault();
    capture(b.el, e.pointerId);
    b.pointers.add(e.pointerId);
    tryFullscreen();
    rebuildButtons();
  };
  const up = (e) => {
    b.pointers.delete(e.pointerId);
    rebuildButtons();
  };
  b.el.addEventListener('pointerdown', down);
  b.el.addEventListener('pointerup', up);
  b.el.addEventListener('pointercancel', up);
  b.el.addEventListener('lostpointercapture', up);
}

// ---------- stick (8-way, relative to its own centre) ----------

const stickEl = $('stick');
const knob = $('knob');
const stick = { pointer: null };
const arrows = { u: stickEl.querySelector('.u'), d: stickEl.querySelector('.d'), l: stickEl.querySelector('.l'), r: stickEl.querySelector('.r') };
const DIR_BITS = BTN.UP | BTN.DOWN | BTN.LEFT | BTN.RIGHT;

function setKnob(x, y) {
  knob.style.transform = `translate(${x}px, ${y}px)`;
}
function paintArrows() {
  arrows.u.classList.toggle('on', !!(mask & BTN.UP));
  arrows.d.classList.toggle('on', !!(mask & BTN.DOWN));
  arrows.l.classList.toggle('on', !!(mask & BTN.LEFT));
  arrows.r.classList.toggle('on', !!(mask & BTN.RIGHT));
}

function stickMove(e) {
  const r = stickEl.getBoundingClientRect();
  const R = r.width / 2;
  let dx = e.clientX - (r.left + R);
  let dy = e.clientY - (r.top + R);
  const dead = R * 0.28;
  let m = 0;
  if (dx < -dead) m |= BTN.LEFT;
  else if (dx > dead) m |= BTN.RIGHT;
  if (dy < -dead) m |= BTN.UP;
  else if (dy > dead) m |= BTN.DOWN;
  const len = Math.hypot(dx, dy);
  const max = R * 0.55;
  if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
  setKnob(dx, dy);
  const before = mask & DIR_BITS;
  mask = (mask & ~DIR_BITS) | m;
  if (body.classList.contains('lobby')) {
    if ((m & BTN.LEFT) && !(before & BTN.LEFT)) choose(pick - 1);
    else if ((m & BTN.RIGHT) && !(before & BTN.RIGHT)) choose(pick + 1);
  }
  paintArrows();
  send();
}
function stickEnd(e) {
  if (stick.pointer !== e.pointerId) return;
  stick.pointer = null;
  setKnob(0, 0);
  mask &= ~DIR_BITS;
  paintArrows();
  send();
}

stickEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  // Mobile browsers sometimes never deliver the end event for a touch (system gestures, palm
  // rejection, fullscreen/orientation changes). Latching onto the old id would ignore every new
  // touch until the page is backgrounded, so a fresh touch on the stick always takes it over.
  stick.pointer = e.pointerId;
  capture(stickEl, e.pointerId);
  tryFullscreen();
  stickMove(e);
});
stickEl.addEventListener('pointermove', (e) => { if (stick.pointer === e.pointerId) stickMove(e); });
stickEl.addEventListener('pointerup', stickEnd);
stickEl.addEventListener('pointercancel', stickEnd);
stickEl.addEventListener('lostpointercapture', stickEnd);

// ---------- hygiene ----------

// Window-level safety net, capture phase so it runs before the element handlers.
// A primary touch pointerdown means no other finger is on the glass, so anything still held is
// a touch whose end event was lost: drop it before the new touch is handled.
addEventListener('pointerdown', (e) => {
  if (e.isPrimary && e.pointerType === 'touch' && (stick.pointer !== null || buttons.some((b) => b.pointers.size))) {
    releaseAll();
  }
}, true);
// End events that land outside the element (capture lost or never taken) still release it.
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, (e) => {
    stickEnd(e);
    let changed = false;
    for (const b of buttons) changed = b.pointers.delete(e.pointerId) || changed;
    if (changed) rebuildButtons();
  }, true);
}

for (const type of ['contextmenu', 'gesturestart', 'gesturechange', 'dblclick']) {
  addEventListener(type, (e) => e.preventDefault());
}
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
addEventListener('blur', releaseAll);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseAll();
  else net.reconnectNow();
});
addEventListener('online', () => net.reconnectNow());

// Re-assert the held state now and then so a dropped packet can't leave a button stuck on the display.
setInterval(() => send(true), 400);

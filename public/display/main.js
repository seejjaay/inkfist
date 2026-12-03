// Monitor side. Owns the authoritative sim; phones (and the keyboard) only supply held-button bitmasks.

import { connect } from '../shared/transport.js';
import { BTN, SLOTS } from '../shared/protocol.js';
import { Match } from '../game/match.js';
import { Renderer } from '../game/render.js';
import { snapshot } from '../game/spectate.js';
import { ROSTER } from '../shared/roster.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const debug = params.has('debug');
const ATTACK_MASK = BTN.P | BTN.K | BTN.S;
const STEP_MS = 1000 / 60;

const match = new Match();
const renderer = new Renderer($('game'));

// ---------- input sources ----------

const phone = { p1: false, p2: false };      // phone currently connected
const kbUsed = { p1: false, p2: false };     // keyboard has been touched for this slot
const phoneBits = { p1: 0, p2: 0 };
const kbBits = { p1: 0, p2: 0 };
const ready = { p1: false, p2: false };
const lastBits = { p1: 0, p2: 0 };

const KEYMAP = {
  KeyW: ['p1', BTN.UP], KeyA: ['p1', BTN.LEFT], KeyS: ['p1', BTN.DOWN], KeyD: ['p1', BTN.RIGHT],
  KeyF: ['p1', BTN.P], KeyG: ['p1', BTN.K], KeyH: ['p1', BTN.B], KeyJ: ['p1', BTN.S], KeyR: ['p1', BTN.H],
  ArrowUp: ['p2', BTN.UP], ArrowLeft: ['p2', BTN.LEFT], ArrowDown: ['p2', BTN.DOWN], ArrowRight: ['p2', BTN.RIGHT],
  KeyK: ['p2', BTN.P], KeyL: ['p2', BTN.K], Semicolon: ['p2', BTN.B], Quote: ['p2', BTN.S], KeyP: ['p2', BTN.H],
  Numpad1: ['p2', BTN.P], Numpad2: ['p2', BTN.K], Numpad3: ['p2', BTN.B], Numpad0: ['p2', BTN.S], Numpad5: ['p2', BTN.H],
};

const PICKKEYS = { KeyQ: ['p1', -1], KeyE: ['p1', 1], Comma: ['p2', -1], Period: ['p2', 1] };

addEventListener('keydown', (e) => {
  if (e.code === 'Escape') { toLobby(); return; }
  const pk = PICKKEYS[e.code];
  if (pk) { e.preventDefault(); kbUsed[pk[0]] = true; pickFor(pk[0], match.picks[SLOTS.indexOf(pk[0])] + pk[1]); return; }
  const m = KEYMAP[e.code];
  if (!m) return;
  e.preventDefault();
  kbBits[m[0]] |= m[1];
  latch[m[0]] |= m[1];
  kbUsed[m[0]] = true;
  updateLobby();
});
addEventListener('keyup', (e) => {
  const m = KEYMAP[e.code];
  if (m) kbBits[m[0]] &= ~m[1];
});
addEventListener('blur', () => { kbBits.p1 = 0; kbBits.p2 = 0; });

// Presses are latched until the next sim step, so a tap shorter than one frame (a quick
// phone tap whose down+up arrive together) still registers as a 1-frame press.
const latch = { p1: 0, p2: 0 };
const bitsFor = (slot) => {
  const b = phoneBits[slot] | kbBits[slot] | latch[slot];
  latch[slot] = 0;
  return b;
};
const slotUp = (slot) => phone[slot] || kbUsed[slot];

// ---------- network ----------

const savedRoom = sessionStorage.getItem('kentte-room') || '';
let token = sessionStorage.getItem('kentte-token');
if (!token) {
  token = crypto.randomUUID?.() || String(Math.random()).slice(2) + Date.now();
  sessionStorage.setItem('kentte-token', token);
}
const net = connect({ role: 'display', room: params.get('room') || savedRoom, token });
let roomCode = '';
let watchUrl = '';
let watchers = 0;      // spectators currently connected; we only stream while this is > 0
let pendingEv = [];    // events since the last snapshot, so spectators see hit splats too
let lastSnap = 0;

net.on('watchers', ({ n }) => { watchers = n; });

$('copy-watch').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(watchUrl);
    $('copy-watch').textContent = 'copied ✓';
  } catch {
    $('copy-watch').textContent = 'select the link and copy';
  }
  setTimeout(() => { $('copy-watch').textContent = 'copy link'; }, 1800);
});

// New room code. Kicks anyone connected, so it takes two taps within 3 s.
let newRoomArmed = null;
$('new-room').addEventListener('click', () => {
  const btn = $('new-room');
  if (!newRoomArmed) {
    const anyone = phone.p1 || phone.p2 || watchers > 0;
    if (anyone) {
      btn.textContent = 'tap again: kicks everyone';
      newRoomArmed = setTimeout(() => { newRoomArmed = null; btn.textContent = 'new code'; }, 3000);
      return;
    }
  }
  clearTimeout(newRoomArmed);
  newRoomArmed = null;
  btn.textContent = 'new code';
  net.send({ t: 'closeroom' });
  sessionStorage.removeItem('kentte-room');
  phone.p1 = phone.p2 = false;
  phoneBits.p1 = phoneBits.p2 = 0;
  ready.p1 = ready.p2 = false;
  watchers = 0;
  $('code').textContent = '····';
  $('qr').innerHTML = '';
  updateLobby();
  net.switchRoom('');
});

net.on('room', ({ room }) => {
  roomCode = room;
  sessionStorage.setItem('kentte-room', room);
  $('code').textContent = room;
  loadQr(room);
});

async function loadQr(room) {
  try {
    const res = await fetch(`/api/join?room=${room}`);
    const { url, svg, watchUrl: wu } = await res.json();
    $('qr').innerHTML = svg;
    $('url').textContent = url.replace(/^https?:\/\//, '');
    watchUrl = wu;
    $('watch-link').textContent = wu.replace(/^https?:\/\//, '');
  } catch {
    $('url').textContent = 'could not build join link';
  }
}

net.on('join', ({ slot }) => {
  phone[slot] = true;
  pushStatus(slot);
  updateLobby();
});
net.on('leave', ({ slot }) => {
  phone[slot] = false;
  phoneBits[slot] = 0;
  ready[slot] = false;
  updateLobby();
});
const padSeen = { p1: 0, p2: 0 };
net.on('pad', ({ slot, msg }) => {
  if (msg.t === 'pick') { pickFor(slot, msg.c); return; }
  if (msg.t === 'in') {
    phoneBits[slot] = msg.b | 0;
    latch[slot] |= msg.b | 0;
    padSeen[slot] = performance.now();
  }
});
// If the display's own socket drops, forget phones until the server replays joins on reconnect.
net.on('close', () => { phone.p1 = phone.p2 = false; phoneBits.p1 = phoneBits.p2 = 0; updateLobby(); });

function toPad(slot, msg) { net.send({ t: 'to', slot, msg }); }

function pushStatus(slot) {
  const inLobby = match.phase === 'lobby' || match.phase === 'matchEnd';
  toPad(slot, {
    t: 'status',
    mode: inLobby ? 'lobby' : 'fight',
    text: match.phase === 'matchEnd' ? 'Pick, then PUNCH to rematch' : inLobby ? 'Pick a fighter, then PUNCH' : '',
  });
  const f = match.fighters[SLOTS.indexOf(slot)];
  toPad(slot, { t: 'hp', hp: f.hp, max: f.char.stats.hp });
  toPad(slot, { t: 'pick', c: match.picks[SLOTS.indexOf(slot)] });
}

/** A player chose a fighter (phone or keyboard). Only allowed while no match is running. */
function pickFor(slot, index) {
  const phase = match.phase;
  if (phase !== 'lobby' && phase !== 'matchEnd') return;
  const i = SLOTS.indexOf(slot);
  match.setPick(i, index);
  ready[slot] = false; // changing your mind un-readies you
  toPad(slot, { t: 'pick', c: match.picks[i] });
  updateLobby();
}

// ---------- lobby ----------

function updateLobby() {
  for (const s of SLOTS) {
    const up = slotUp(s);
    const el = $('slot-' + s);
    el.classList.toggle('up', up);
    el.classList.toggle('ready', up && ready[s]);
    $('char-' + s).textContent = up ? ROSTER[match.picks[SLOTS.indexOf(s)]].name : '';
    $('state-' + s).textContent = !up ? 'waiting for a phone…' : ready[s] ? 'READY' : phone[s] ? 'connected' : 'keyboard';
  }
  const need = SLOTS.filter((s) => !slotUp(s)).length;
  $('hint').textContent = need === 2 ? 'Scan the code to join.'
    : need === 1 ? 'One more player to go…'
    : 'Pick a fighter, then press PUNCH when you\'re ready.';
}

function toLobby() {
  match.backToLobby();
  ready.p1 = ready.p2 = false;
  $('lobby').classList.remove('gone');
  updateLobby();
  for (const s of SLOTS) if (phone[s]) pushStatus(s);
}

function beginMatch() {
  match.start();
  ready.p1 = ready.p2 = false;
  $('lobby').classList.add('gone');
  for (const s of SLOTS) if (phone[s]) toPad(s, { t: 'status', mode: 'fight', text: '' });
}

/** Attack-button presses mean "ready" in the lobby and on the winner screen. */
function readyInput(slot, bits) {
  const pressed = bits & ~lastBits[slot];
  lastBits[slot] = bits;
  if (!(pressed & ATTACK_MASK)) return;
  const phase = match.phase;
  if (phase !== 'lobby' && phase !== 'matchEnd') return;
  if (!slotUp(slot)) return;
  ready[slot] = true;
  updateLobby();
  if (ready.p1 && ready.p2) {
    if (phase === 'lobby') beginMatch();
    else { match.start(); ready.p1 = ready.p2 = false; for (const s of SLOTS) if (phone[s]) toPad(s, { t: 'status', mode: 'fight', text: '' }); }
  }
}

// ---------- loop ----------

let last = performance.now();
let acc = 0;
const sent = { hp: [-1, -1], max: [0, 0], phase: '' };

function frame(now) {
  const dt = Math.min(100, now - last);
  last = now;

  // Missing phone mid-match = pause. A slot with no input source at all can't be fought.
  const playing = match.phase !== 'lobby' && match.phase !== 'matchEnd';
  // Phones resend their held state every 0.4 s. Silence for 1.5 s means the phone is gone or the link
  // stalled, so let go of its buttons instead of leaving a fighter walking/blocking on stale input.
  for (const s of SLOTS) if (phoneBits[s] && now - padSeen[s] > 1500) phoneBits[s] = 0;
  const missing = SLOTS.filter((s) => !slotUp(s));
  const wasPaused = match.paused;
  match.paused = playing && missing.length > 0;
  if (wasPaused && !match.paused) acc = 0;

  acc += dt * match.timeScale;
  let steps = 0;
  while (acc >= STEP_MS && steps < 6) {
    const bits = [bitsFor('p1'), bitsFor('p2')];
    readyInput('p1', bits[0]);
    readyInput('p2', bits[1]);
    match.step(bits);
    for (const ev of match.events) handleEvent(ev);
    acc -= STEP_MS;
    steps++;
  }
  if (steps === 6) acc = 0;

  syncPads();

  const pausedMsg = match.paused ? `${missing.map((s) => s.toUpperCase()).join(' & ')} reconnecting…` : null;
  if (watchers > 0) {
    if (now - lastSnap >= 33) {
      lastSnap = now;
      net.send({ t: 'snap', d: snapshot(match, { ev: pendingEv, rd: [ready.p1, ready.p2], pm: pausedMsg }) });
      pendingEv = [];
    }
  } else if (pendingEv.length) {
    pendingEv = [];
  }

  renderer.draw(match, {
    debug,
    hud: match.phase !== 'lobby',
    ready: [ready.p1, ready.p2],
    pausedMsg,
    watchers,
  });
  requestAnimationFrame(frame);
}

function handleEvent(ev) {
  renderer.onEvent(ev, match);
  if (watchers > 0) pendingEv.push(ev);
  if (ev.type === 'hit') {
    toPad(SLOTS[ev.slot], { t: 'buzz', ms: ev.ko ? 400 : ev.heavy ? 160 : 55 });
    toPad(SLOTS[ev.by], { t: 'buzz', ms: 18 });
  } else if (ev.type === 'block') {
    toPad(SLOTS[ev.slot], { t: 'buzz', ms: 25 });
  } else if (ev.type === 'special') {
    toPad(SLOTS[ev.slot], { t: 'cd', ms: Math.round((ev.frames / 60) * 1000) });
  } else if (ev.type === 'heal') {
    toPad(SLOTS[ev.slot], { t: 'cd', ms: Math.round((ev.frames / 60) * 1000), what: 'heal' });
  } else if (ev.type === 'healBreak') {
    toPad(SLOTS[ev.slot], { t: 'buzz', ms: 120 });
  } else if (ev.type === 'denied') {
    toPad(SLOTS[ev.slot], { t: 'deny', what: ev.what });
  } else if (ev.type === 'matchEnd') {
    for (const s of SLOTS) if (phone[s]) pushStatus(s);
  }
}

/** Tell phones their health and mode, only when it changed. */
function syncPads() {
  for (let i = 0; i < 2; i++) {
    const { hp, char } = match.fighters[i];
    const max = char.stats.hp;
    if (hp !== sent.hp[i] || max !== sent.max[i]) {
      sent.hp[i] = hp;
      sent.max[i] = max;
      toPad(SLOTS[i], { t: 'hp', hp, max });
    }
  }
  if (match.phase !== sent.phase) {
    sent.phase = match.phase;
    if (match.phase === 'intro') for (const s of SLOTS) toPad(s, { t: 'cd', ms: 0 }); // new round: specials ready
    if (match.phase === 'intro') SLOTS.forEach((s, i) => toPad(s, { t: 'hp', hp: match.fighters[i].hp, max: match.fighters[i].char.stats.hp }));
  }
}

updateLobby();
requestAnimationFrame(frame);

// Handy for poking at the sim from the console while tuning.
window.kentte = { match, renderer, phoneBits, phone, ready };

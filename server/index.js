// Static file server + dumb WebSocket relay.
// No game logic lives here: the display is authoritative, phones only send inputs.
// Swapping this for a hosted relay later only has to keep the message shapes in shared/protocol.js.

import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SLOT_RESERVE_MS = 60_000; // a dropped phone keeps its slot this long
const MAX_ROOMS = 200;
const MAX_WATCHERS = 50; // per room
const SLOTS = ['p1', 'p2'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

// ---------- LAN address ----------

function lanAddresses() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      out.push({ name, address: a.address });
    }
  }
  const virtual = /vethernet|virtualbox|vmware|wsl|hyper-v|docker|loopback|tailscale|zerotier/i;
  const rank = ({ name, address }) => {
    let r = 0;
    if (virtual.test(name)) r += 100;
    if (address.startsWith('192.168.')) r += 0;
    else if (address.startsWith('10.')) r += 1;
    else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) r += 2;
    else if (address.startsWith('169.254.')) r += 50;
    else r += 3;
    return r;
  };
  return out.sort((a, b) => rank(a) - rank(b));
}

const lanIp = process.env.HOST_IP || lanAddresses()[0]?.address || 'localhost';

// ---------- HTTP ----------

async function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/display.html';
  if (pathname === '/pad') pathname = '/pad.html';
  const file = path.resolve(PUBLIC_DIR, '.' + decodeURIComponent(pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}

/** Address phones should use. Behind a host's proxy that's the public https origin; on a dev PC it's the LAN IP. */
function publicBase(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return `http://${lanIp}:${PORT}`;
  return `${proto === 'https' ? 'https' : 'http'}://${host}`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    return;
  }
  if (url.pathname === '/api/join') {
    const room = (url.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6);
    const joinUrl = `${publicBase(req)}/pad.html?room=${room}`;
    const svg = await QRCode.toString(joinUrl, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#1b1612', light: '#00000000' },
    });
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ url: joinUrl, svg, watchUrl: `${publicBase(req)}/watch.html?room=${room}` }));
    return;
  }
  serveStatic(req, res, url.pathname);
});

// ---------- Rooms ----------

/** @type {Map<string, {display: import('ws').WebSocket|null, slots: Record<string, {ws: any, id: string|null, timer: any}>}>} */
const rooms = new Map();

function newRoomCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O to avoid misreads
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function getRoom(code, create) {
  let room = rooms.get(code);
  if (!room && create) {
    room = {
      display: null,
      watchers: new Set(),
      slots: Object.fromEntries(SLOTS.map((s) => [s, { ws: null, id: null, timer: null }])),
    };
    rooms.set(code, room);
  }
  return room;
}

const send = (ws, obj) => ws && ws.readyState === 1 && ws.send(JSON.stringify(obj));

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

wss.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const role = q.get('role');
  if (role === 'display') onDisplay(ws, q);
  else if (role === 'pad') onPad(ws, q);
  else if (role === 'watch') onWatch(ws, q);
  else ws.close(1008, 'bad role');
});

/** Spectators: view-only. The display streams snapshots, the relay fans them out. */
function onWatch(ws, q) {
  let code = (q.get('room') || '').toUpperCase();
  if (!code) {
    const live = [...rooms.entries()].filter(([, r]) => r.display);
    if (live.length === 1) code = live[0][0];
  }
  const room = rooms.get(code);
  if (!room) {
    send(ws, { t: 'noroom' });
    ws.close(4004, 'no room');
    return;
  }
  if (room.watchers.size >= MAX_WATCHERS) {
    send(ws, { t: 'full' });
    ws.close(4003, 'full');
    return;
  }
  room.watchers.add(ws);
  send(ws, { t: 'watching', room: code, up: !!room.display });
  send(room.display, { t: 'watchers', n: room.watchers.size });
  ws.on('message', () => {}); // view-only: anything a spectator sends is ignored
  ws.on('close', () => {
    room.watchers.delete(ws);
    send(room.display, { t: 'watchers', n: room.watchers.size });
  });
}

function onDisplay(ws, q) {
  // A display may only (re)claim a room it created: the token is a secret kept in its sessionStorage.
  // Without that, anyone who guesses a 4-letter code could kick the real monitor out.
  const token = (q.get('token') || '').slice(0, 64);
  let code = (q.get('room') || '').toUpperCase();
  const valid = /^[A-Z]{4}$/.test(code);
  let room = valid ? rooms.get(code) : undefined;
  if (room && room.token && room.token !== token) room = undefined; // someone else's room
  if (!room) {
    if (rooms.size >= MAX_ROOMS) {
      ws.close(4005, 'server busy');
      return;
    }
    if (!valid || rooms.has(code)) code = newRoomCode();
    room = getRoom(code, true);
    room.token = token;
  }
  if (room.display && room.display !== ws) room.display.close(4000, 'replaced');
  room.display = ws;
  send(ws, { t: 'room', room: code });
  send(ws, { t: 'watchers', n: room.watchers.size });
  for (const s of SLOTS) {
    if (room.slots[s].ws) {
      send(ws, { t: 'join', slot: s });
      send(room.slots[s].ws, { t: 'display', up: true });
    }
  }
  for (const w of room.watchers) send(w, { t: 'display', up: true });

  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg.t === 'closeroom') {
      // Monitor asked for a new code: release everyone in this room and forget it.
      for (const s of SLOTS) {
        const e = room.slots[s];
        clearTimeout(e.timer);
        e.id = null;
        const p = e.ws;
        e.ws = null;
        if (p) { send(p, { t: 'closed' }); p.close(4004, 'room closed'); }
      }
      for (const w of room.watchers) { send(w, { t: 'closed' }); w.close(4004, 'room closed'); }
      room.watchers.clear();
      rooms.delete(code);
      room.display = null;
      ws.close(4001, 'room closed');
      return;
    }
    if (msg.t === 'snap' && msg.d) {
      if (!room.watchers.size) return;
      const out = JSON.stringify({ t: 'snap', d: msg.d });
      for (const w of room.watchers) {
        // Slow spectators just miss frames instead of building a backlog.
        if (w.readyState === 1 && w.bufferedAmount < 64 * 1024) w.send(out);
      }
      return;
    }
    if (msg.t !== 'to' || !msg.msg) return;
    const targets = msg.slot === 'all' ? SLOTS : [msg.slot];
    for (const s of targets) send(room.slots[s]?.ws, msg.msg);
  });

  ws.on('close', () => {
    if (room.display !== ws) return;
    room.display = null;
    for (const s of SLOTS) send(room.slots[s].ws, { t: 'display', up: false });
    for (const w of room.watchers) send(w, { t: 'display', up: false });
    // Drop the room once nobody is left in it.
    setTimeout(() => {
      if (!room.display && !room.watchers.size && SLOTS.every((s) => !room.slots[s].ws)) rooms.delete(code);
    }, SLOT_RESERVE_MS);
  });
}

function onPad(ws, q) {
  let code = (q.get('room') || '').toUpperCase();
  // Convenience for local play: with no code and exactly one live room, join it.
  if (!code) {
    const live = [...rooms.entries()].filter(([, r]) => r.display);
    if (live.length === 1) code = live[0][0];
  }
  const room = getRoom(code, false);
  if (!room) {
    send(ws, { t: 'noroom' });
    ws.close(4004, 'no room');
    return;
  }
  const id = (q.get('id') || '').slice(0, 64) || null;

  // Reclaim own slot first, then take a free one.
  let slot = SLOTS.find((s) => id && room.slots[s].id === id);
  if (!slot) slot = SLOTS.find((s) => !room.slots[s].ws && !room.slots[s].id);
  if (!slot) {
    send(ws, { t: 'full' });
    ws.close(4003, 'full');
    return;
  }

  const entry = room.slots[slot];
  clearTimeout(entry.timer);
  if (entry.ws && entry.ws !== ws) entry.ws.close(4000, 'replaced');
  entry.ws = ws;
  entry.id = id;
  send(ws, { t: 'slot', slot, room: code });
  send(ws, { t: 'display', up: !!room.display });
  send(room.display, { t: 'join', slot });

  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg.t === 'in' && Number.isInteger(msg.b)) {
      send(room.display, { t: 'pad', slot, msg: { t: 'in', b: msg.b & 0x1ff } });
    } else if (msg.t === 'pick' && Number.isInteger(msg.c) && msg.c >= 0 && msg.c < 8) {
      send(room.display, { t: 'pad', slot, msg: { t: 'pick', c: msg.c } });
    } else if (msg.t === 'leave') {
      entry.id = null; // explicit leave frees the slot immediately on close
    }
  });

  ws.on('close', () => {
    if (entry.ws !== ws) return;
    entry.ws = null;
    send(room.display, { t: 'leave', slot });
    if (entry.id) {
      entry.timer = setTimeout(() => { if (!entry.ws) entry.id = null; }, SLOT_RESERVE_MS);
    }
  });
}

// Keep-alive so dead phone connections (screen locked, Wi-Fi dropped) get noticed.
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 2000); // a vanished client is noticed within 2-4 s (hosts' proxies don't always pass close frames on)
wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
});

server.listen(PORT, () => {
  console.log(`\n  KENTTE is running\n`);
  console.log(`  Monitor:  http://localhost:${PORT}/`);
  console.log(`  Phones:   http://${lanIp}:${PORT}/pad   (or scan the QR on the monitor)`);
  const others = lanAddresses().map((a) => a.address).filter((a) => a !== lanIp);
  if (others.length) console.log(`  Other addresses: ${others.join(', ')}  (set HOST_IP to override)`);
  console.log(`\n  Windows: allow Node through the firewall on Private networks, or phones can't connect.\n`);
});

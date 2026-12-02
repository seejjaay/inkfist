// The only networking surface the game touches. Going online later means
// pointing this at a hosted relay that speaks the same messages.

export function connect({ role, room = '', id = '', token = '' }) {
  const handlers = new Map();
  const params = { role, room, id, token };
  let ws = null;
  let closed = false;
  let retries = 0;
  let retryTimer = null;

  const emit = (type, payload) => {
    for (const fn of handlers.get(type) || []) fn(payload);
  };

  function open() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    ws = new WebSocket(`${proto}://${location.host}/ws?${qs}`);
    ws.onopen = () => {
      retries = 0;
      emit('open');
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.t === 'room') params.room = msg.room; // reconnects reclaim the same room
      emit(msg.t, msg);
    };
    ws.onclose = (e) => {
      emit('close', e);
      // 4003 = room full, 4004 = no such room: retrying won't help.
      if (closed || e.code === 4003 || e.code === 4004) return;
      const delay = Math.min(2000, 200 * 2 ** retries++);
      retryTimer = setTimeout(open, delay);
    };
  }

  open();

  return {
    on(type, fn) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(fn);
      return () => handlers.get(type).delete(fn);
    },
    send(obj) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(obj));
        return true;
      }
      return false;
    },
    get connected() {
      return !!ws && ws.readyState === WebSocket.OPEN;
    },
    /** Drop the current connection and reconnect to another room ('' = ask the server for a fresh one). */
    switchRoom(room = '') {
      params.room = room;
      clearTimeout(retryTimer);
      const old = ws;
      if (old) { old.onclose = null; old.onmessage = null; old.close(); }
      retries = 0;
      open();
    },
    reconnectNow() {
      if (closed || (ws && ws.readyState <= WebSocket.OPEN)) return;
      clearTimeout(retryTimer);
      open();
    },
    close() {
      closed = true;
      clearTimeout(retryTimer);
      ws?.close();
    },
  };
}

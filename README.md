# INKFIST

Stick-figure 1v1 fighter. One monitor shows the fight, two phones are the controllers.

## Run

```
npm install
npm start
```

1. Open `http://localhost:3000/` on the PC driving the monitor.
2. Scan the QR code with each phone (same Wi-Fi). Hold the phone in landscape.
3. Each player presses PUNCH when ready. Best of 3.

The **new code** button under the room code starts a fresh room (a second tap is needed if anyone is connected, since it disconnects their phones and spectators).

Windows will ask to let Node through the firewall the first time. Allow **Private networks**, or the phones can't reach the PC. If the QR points at the wrong network adapter, start with `HOST_IP=192.168.x.x npm start`.

No phone handy? Keyboard works too. P1: `WASD` + `F` punch, `G` kick, `H` block, `J` special. P2: arrows + `K` `L` `;` `'`. `Esc` returns to the lobby. Add `?debug` to the display URL to draw hurt/hit boxes.

## Spectating

The lobby shows a spectator link (`/watch.html?room=XXXX`) with a copy button. Anyone who opens it sees the live fight, view-only, drawn with the same renderer. The monitor only streams (about 30 snapshots/s, under 1 KB each) while someone is watching, up to 50 spectators per room. Keep the monitor tab in the foreground, because browsers pause background tabs and the stream pauses with them.

## Moves

| Input | Move | Level |
|---|---|---|
| Punch | Jab | high (ducks under it) |
| Kick | Kick | mid |
| Down + Punch | Crouch jab | mid |
| Down + Kick | Sweep (knocks down) | low |
| Punch/Kick in air | Jump kick | mid |
| Special | Uppercut (launches, slow) | mid |
| Block | Stand block: stops high and mid | |
| Down + Block | Crouch block: stops low only | |

## Layout

- `server/index.js`: static files plus a dumb WebSocket relay (rooms, slots). No game logic.
- `public/shared/`: message shapes and the swappable `transport.js` (the only networking the game touches).
- `public/game/`: simulation (`fighter.js`, `moves.js`, `match.js`, `stick.js`, pure and tested) and `render.js`.
- `public/display/`, `public/pad/`: the two clients. The display is authoritative; phones only send held buttons.

`npm test` runs the simulation tests.

## Going online later

Replace the Node relay with a hosted one that speaks the same messages (see `public/shared/protocol.js`), and point `transport.js` at it. Expect 50-150 ms extra input lag versus LAN.

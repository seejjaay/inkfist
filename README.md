# KENTTE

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

No phone handy? Keyboard works too. P1: `WASD` + `F` punch, `G` kick, `H` block, `J` special, `R` heal. P2: arrows + `K` `L` `;` `'`, `P` heal. `Esc` returns to the lobby. Add `?debug` to the display URL to draw hurt/hit boxes.

## Spectating

The lobby shows a spectator link (`/watch.html?room=XXXX`) with a copy button. Anyone who opens it sees the live fight, view-only, drawn with the same renderer. The monitor only streams (about 30 snapshots/s, under 1 KB each) while someone is watching, up to 50 spectators per room. Keep the monitor tab in the foreground, because browsers pause background tabs and the stream pauses with them.

## Fighters

Pick on your phone in the lobby (tap a card, or flick the stick left/right). Keyboard: `Q`/`E` for P1, `,`/`.` for P2. Changing your pick un-readies you. Mirror matches are fine.

Move inputs are direction + button: standing, **down**, **forward**, and in the **air**.

| | Ronin (100 hp, balanced) | Ox (120 hp, slow, heavy) | Crane (90 hp, fast, fragile) |
|---|---|---|---|
| Punch | Jab (high) | Hook (high, slow) | Flick (high, very fast) |
| Kick | Kick (mid) | Stomp (mid, 12 dmg) | Whip kick (mid) |
| Down + Punch | Crouch jab | Gut punch | Low flick |
| Down + Kick | Sweep (low, knockdown) | Shin kick (low, knockdown) | Heel sweep (low, knockdown) |
| Air Punch/Kick | Jump kick | Splash (big hitbox) | Dive kick (steep, fast) |
| Special | Uppercut (launcher) | Haymaker (22 dmg, launcher) | Spin kick (3 hits, last launches) |
| Forward + Special | Shoulder rush | **Bear hug** (command grab) | Lunge kick (long dash) |
| Down + Special | Rising kick (anti-air) | Quake stomp (wide low) | **Feather dart** (projectile) |

**Special cooldown:** every special (the three Special-button moves) starts a cooldown shared by that fighter's specials, so you can't spam them. Heavy specials recharge longer: Ronin 3.5-4 s, Ox 4.5-6 s (bear hug is the longest), Crane 2.5-4.5 s (darts are the quickest). The meter under each health bar shows the recharge, the phone's SPECIAL button fills up as it recharges, and pressing it early buzzes and shakes it. A special pressed up to 5 frames early still fires when it's ready, and every round starts with specials ready.

**Heal:** the small HEAL button above the diamond starts a 4 s channel that restores up to 20 HP (1 HP every 12 frames). The fighter stands still while healing: moving, attacking, blocking or getting hit ends it early, and since a healer can't block, every hit lands. Each press starts a 12 s cooldown, even if the heal gets cut short. It does nothing at full HP or while on cooldown (the button shakes instead). Crouching also no longer roots you: hold down + left/right to crouch-walk at half speed.

Block stops high and mid when standing; Down + Block stops low only. A grab ignores block but whiffs on airborne targets. Darts are stopped by a standing block and fly past fighters who are down or launched.

## Layout

- `server/index.js`: static files plus a dumb WebSocket relay (rooms, slots). No game logic.
- `public/shared/`: message shapes and the swappable `transport.js` (the only networking the game touches).
- `public/game/`: simulation (`fighter.js`, `match.js`, `moves.js`, `stick.js`, plus `characters.js` for the roster, pure and tested) and `render.js`. Add a fighter by adding an entry to `characters.js` and `shared/roster.js`.
- `public/display/`, `public/pad/`: the two clients. The display is authoritative; phones only send held buttons.

`npm test` runs the simulation tests.

## Going online later

Replace the Node relay with a hosted one that speaks the same messages (see `public/shared/protocol.js`), and point `transport.js` at it. Expect 50-150 ms extra input lag versus LAN.

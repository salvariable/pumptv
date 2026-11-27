# PUMP.TV

> A second-screen game: your phone is the pump, the TV is the balloon, and the hose between them is the real route of every tap across the internet.

**[Live Demo →](https://pumptv.up.railway.app)**

Open `/play` on a desktop or TV browser and scan the QR with your phone. Tap PUMP as fast as you can to inflate the balloon before the air runs out. Each tap goes from your phone to the server (Railway, California) and back to the TV, and the screen shows that trip on a dim world map behind the balloon: the route lights up when the air arrives, and the big number is how long your last tap took.

Once paired, the phone is also the TV's remote: its tabs (Play, Leaderboard, Network) are the TV's views, and a click with the TV's mouse moves the phone too.

---

## Architecture

**One room, one state, owned by the server.** The TV and the phone of a pair sit in a *room*. The server keeps the room's whole state (which view is on screen, the round, the balloon, the last tap, the leaderboard) and broadcasts it, versioned, to both screens after every change. Screens never keep their own copy of the game: they render the state and send *intents*.

```
          intent: view / play / pump / save-name
   ┌──────────────┐                     ┌──────────────┐
   │  📺 /play    │ ──────────┐ ┌────── │ 📱 /controller│
   │  renders     │           ▼ ▼       │  renders      │
   │  mouse = intents   ┌──────────────┐ │  remote + PUMP│
   └──────────────┘    │ Server · room │ └──────────────┘
          ▲            │ v, view, game,│        ▲
          └─ room:state│ tap, board    │room:state ─┘
                       └──────────────┘
```

Why: before this, each screen ran its own state machine and the server only relayed events. If the TV navigated to the leaderboard, the page reloaded, created a *new* session and a new QR, while the phone stayed in the old one showing "Play again"; pressing it started a round against nobody. Now a screen that reloads, navigates away or reconnects just receives the current state again.

- **The TV keeps its room.** The room code is in the URL (`/play?room=2BY8U3`) and in `sessionStorage`, so a reload or a trip to `/dashboard` and back reclaims the same room. After a deploy wipes memory, the TV recreates the room with the same code and the phone rejoins on its own.
- **Presence is explicit.** Each screen sees whether the other is there. The phone says "The TV isn't in the room" instead of pretending to play; the TV shows the QR again when the phone drops. A round cannot start unless both are present. A room outlives its TV for 10 minutes.
- **The newest TV wins.** If the same room is opened on another screen, the older one is told and offers a new room.
- **Views are state, not routes.** Game, Leaderboard and Network live inside `/play`. During a round both screens stay on the game.
- **The server runs the game.** It computes the balloon and the round time, so the leaderboard does not trust a client. Scores are saved from the phone (initials) and only for humans.
- **Ready for a relay.** Intents up and versioned snapshots down survive an extra hop that delays or reorders messages: a client keeps only the newest version. In the Network view a relay would be one more measured leg.

### Socket.IO events

| Emitter | Event | Receiver | Purpose |
|---------|-------|----------|---------|
| TV | `room:tv` `{ roomId? }` (ack `{ roomId }`) | Server | Open a room, or take it back after a reload, navigation or deploy |
| Phone | `room:phone` `{ roomId, client }` (ack) | Server | Join the room in the QR; the same tab can retake its seat |
| Either | `room:intent` | Server | `view`, `play`, `pump` (phone, with `sentAt` in server time), `save-name` (phone) |
| Server | `room:state` | Both | The whole room: `{ id, epoch, v, view, tv, phone, game, tap, board }` |
| Server | `room:replaced` / `room:closed` | TV / Phone | Another TV took the room / the room expired |

### Round lifecycle

```
lobby ──play──► countdown (3 s, same server time on both screens) ──► playing ──size ≥ 100──► won
  ▲                                                                                          │
  └──────────────────────────── play (AGAIN) ◄── save-name → view: leaderboard ◄─────────────┘
```

---

## Game mechanics

The balloon has a size from `0` to `100`, kept by the server as "size `s` at server time `t`":

- Each pump during a round: `size += 3`
- Continuous decay: `−1` every `140 ms` (`size(now) = s − (now − t) / 140`)
- Win: reach `100`. The time is measured by the server from the end of the countdown.

The TV computes the same formula every frame with its estimate of the server clock (`src/lib/room.ts` is shared), so the balloon shrinks smoothly between messages. On screen the balloon is the hero: it changes color as it fills (indigo → violet → pink → gold), bounces on every pump, trembles past 85 % with the goal ring lit, and floats up with confetti on a win.

### The route behind the balloon

The game screen draws the measured route (phone → edge → server → edge → TV) on a dim world map, framed to the route, with a tether from your city to the balloon. When a tap arrives the balloon reacts at once, and a ball with a fading trail (the same one as the Network view) rides the whole route in slow motion (5× the measured latency, 0.7–1.6 s) and rings where it reaches the balloon. The ball shows the path the air took; the balloon and the ms on screen stay at the real latency. Routes are drawn within 180° of the server, so Tokyo ⇄ California crosses the Pacific.

### Clock sync and one-way latency

Every `net:ping` ack carries the server's `Date.now()`. Each screen estimates its offset NTP-style (`offset = serverNow − (sentAt + rtt/2)`, keeping the lowest-RTT sample of the last 10). That gives:

- the same 3 · 2 · 1 on both screens,
- **phone → server** per tap: the phone stamps each pump with its estimate of server time and the server subtracts,
- **server → TV** per tap: the TV subtracts the server's stamp from its own estimate.

"Your last tap" on the TV is the sum. Both legs assume a symmetric path for the offset, like NTP.

---

## Network viewer

The **Network** view (a tab on the TV and on the phone) is the technical close-up: the route a tap takes from the phone, through Railway's edge, to the server and back down to the TV, slowed down so each leg can be seen. On the phone, the Network tab is a TAP button that sends taps outside a round. The headline is *how long your tap takes to reach the TV*; underneath sit RTT, p95, sample count, edge POP, region, transport, clock offset and the physical minimum (straight-line distance at the speed of light in fiber).

### What it measures, and how

| Item | Source | Notes |
|------|--------|-------|
| Approximate client location (city, country) | Client IP from `x-forwarded-for` → `x-real-ip` → socket address in the Socket.IO handshake, looked up in a **local** [DB-IP Lite City](https://db-ip.com/db/download/ip-to-city-lite) file | No external API ever sees a visitor's IP. Private/LAN IPs show "local network". In dev, `DEV_CLIENT_IP` pretends every visitor has that IP (never in production). |
| Railway edge | `x-railway-edge` header (POP id, e.g. `iad1`, `mex1`) mapped to a city by a static table in `net/places.ts` | `local` in dev. |
| Server region | `RAILWAY_REPLICA_REGION` (e.g. `us-east4-eqdc4a`) mapped to a city | `local` in dev. |
| RTT per leg | Own ping over Socket.IO: every 2 s each screen emits `net:ping` and times the ack with `performance.now()`. Mean and p95 over the last 20 samples. | Phone ↔ server and server ↔ TV. |
| PUMP end to end | ½ RTT(phone) + ½ RTT(TV) | An estimate of the one-way path phone → server → TV; it assumes symmetric legs. |
| Map | Inline SVG, equirectangular, Natural Earth 110m land outline baked into `src/components/world-land.ts` | No map library. The view fits the route and leaves room for the overlays. |
| Packet animation | `requestAnimationFrame` moving dots along the SVG arcs with `getPointAtLength`; uplink lasts ½ RTT(phone), downlink ½ RTT(TV) | Slowed down 5× (with a 450 ms floor per leg) so it can be seen; the card says when the floor kicks in. |
| Physical minimum | Straight-line km between the route's points ÷ 200 km/ms (light in fiber) | A floor no network can beat; compare it with the measured number. |

### Privacy

Locations are city-level from the local GeoIP file; **an IP address never leaves the server**. A screen's city and edge are shared with the screen it is paired with (the TV and the phone that scanned its QR) so both can draw the full route, and they appear on the public `/dashboard`. Nothing is persisted: it all lives in memory and is gone on the next deploy.

### Hop by hop: not shown

Node cannot read the ICMP "time exceeded" replies a traceroute needs, so hops would require a system `tracepath`/`traceroute` binary and a network that lets ICMP back in. Railway containers run without `CAP_NET_RAW` and ICMP is commonly filtered there. Rather than simulate hops, the server runs a 3-hop trace to `1.1.1.1` once at startup and the card reports the real result (on a laptop it usually works; on Railway expect "no binary" or "no hop answered"). Even where it works, a trace would run server → client and the last hops near the visitor usually drop ICMP, so the card sticks to the legs the app can actually measure.

### GeoIP database

The DB is not committed (≈ 100+ MB, refreshed monthly). Download it once:

```bash
npm run geoip   # → data/dbip-city-lite.mmdb (override the path with GEOIP_DB)
```

`npm run build` also fetches it when it is missing (`--if-missing`), so a fresh host such as Railway gets it with no extra config; if the download fails the build still passes and the map falls back to a schematic route. Attribution (required by CC BY 4.0) is shown in the card: *IP Geolocation by DB-IP*.

### Socket.IO events

| Emitter | Event | Receiver | Purpose |
|---------|-------|----------|---------|
| Any screen | `net:hello` (ack) | Server | Own location, edge, server region, hop-by-hop probe result |
| Any screen | `net:ping` (ack: server `Date.now()`) | Server | RTT sample and clock offset |
| Any screen | `net:stats` | Server → other screen (`net:peer-stats`) | Share mean/p95 plus the sender's city and edge |
| Dashboard | `dashboard:watch` | Server → `dashboard:update` every 2 s | Live screens, recent visits, totals |

## Dashboard

`/dashboard` is for humans only: who is playing right now (map with a live line from each city to the server, current ping, mean/p95, pumps, time connected), the leaderboard with the city each score was set from, and the last visits. Scores are written by the server when a phone saves its initials after a win; there is no endpoint to post one. The scripts in `agents/` play through the same room protocol against a local server and stay off the leaderboard.

---

## Tech stack

| Layer | Choice | Why |
|-------|--------|-----|
| Framework | Next.js 15 (App Router) | File-based routing for `/play` and `/controller/:id` |
| Language | TypeScript | End-to-end type safety across server and client |
| Real-time | Socket.IO | Event-based WebSocket API with auto-reconnect |
| Styling | Inline CSS-in-JS | Zero dependencies, self-contained components |
| QR | `qrcode.react` | One-line QR generation from any URL |
| Server | Custom Node.js HTTP | Needed for persistent WebSocket connections alongside Next.js |
| Deploy | Railway | Native WebSocket support, zero-config Node.js |

---

## Run locally

```bash
git clone https://github.com/salvariable/pumptv
cd pumptv
npm install
npm run dev
```

Open `http://localhost:3000` on your desktop.

To see the real map locally, fake a visitor and a region:

```bash
DEV_CLIENT_IP=200.45.191.35 RAILWAY_REPLICA_REGION=us-west2 npm run dev   # Buenos Aires → California
```

To test from your phone, find your local IP:

```bash
ipconfig getifaddr en0   # macOS
```

Then open `http://<your-ip>:3000` on both devices.

---

## Project structure

```
pumptv/
├── server.ts                          # Custom HTTP + Socket.IO server
├── game/rooms.ts                      # Rooms: state, intents, presence, balloon, scores
├── net/                               # Server side: GeoIP, edge/region table, traceroute probe, live registry
├── scripts/geoip-download.mjs         # Fetches DB-IP Lite City into data/
├── src/
│   ├── app/
│   │   ├── play/page.tsx              # TV: one page, views from the room state
│   │   └── controller/[sessionId]/   # Phone: remote + PUMP
│   ├── components/GameScene.tsx       # Balloon in front, route on a dim map behind
│   ├── components/net/                # NetworkView, RouteMap (animated route), LiveMap (dashboard), route geometry
│   └── lib/
│       ├── room.ts                    # Room types and balloon math, shared with the server
│       ├── useRoom.ts                 # Sit in a room, keep its state, send intents
│       ├── socket.ts                  # Socket.IO client singleton, server clock estimate
│       └── useNetStats.ts             # Ping loop, mean/p95, peer stats
```

---

## Key design decisions

**The server owns the room.** It used to be a pure relay with the game on the TV; that let the two screens drift apart (see Architecture). Now the server is the only place the game lives, and the screens are views of it.

**The phone is the remote, not just a button.** Paired, it moves the TV between views, starts rounds and takes the initials, the way a TV remote drives a streaming app. The TV's mouse has the same power; the last intent wins.

**No WebRTC.** Peer-to-peer would reduce latency but adds significant complexity (STUN/TURN servers, signaling, NAT traversal). For a second-screen use case where both devices are on the same network, a WebSocket relay through a low-latency server is more than fast enough and far easier to reason about.

---

Built as a technical prototype to demonstrate second-screen gaming architecture.

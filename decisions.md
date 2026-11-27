## 2026-11-27 — Routes drawn within 180° of the server
- **Context:** A visitor in Tokyo with the server in California got a route drawn the long way around (across Asia and Europe) and a map zoomed out to the whole world, because x = lon + 180 is linear.
- **Options:** great-circle paths with a real projection library; split lines at the antimeridian; unwrap each stop's longitude to within 180° of the server and draw the land outline three times.
- **Decision:** unwrap relative to the server, land drawn at −360/0/+360.
- **Why:** the server is the hub of every route, so "nearest copy of each city to the server" is always the short way; it is a few lines in `route.ts` and keeps the equirectangular SVG with no map library.
- **Discarded:** a projection library (heavy for a handful of points); splitting lines (the route would leave one side of the screen and come back on the other).

## 2026-11-27 — Tap on the game screen: Network's ball instead of a flash
- **Context:** on Play, each tap lit the whole route at once and faded in 420 ms; it read as static, while the Network view's ball let you follow each pulse.
- **Options:** keep the flash; replay the ball and delay the balloon until it lands; ball in slow motion with the balloon still reacting on arrival.
- **Decision:** the ball (head + 4 fading dots, ring on landing) rides phone → server → TV → balloon at 5× the measured latency (0.7–1.6 s); the balloon and the ms stay real.
- **Why:** a moving point is what makes the distance felt; tying the balloon to the slow-motion ball would add fake latency to the game.
- **Discarded:** delaying the balloon until the ball lands (the felt latency would be 5× the real one).

## 2026-11-27 — Game screen: balloon in front, route on a dim map, a trail instead of a replay
- **Context:** With the network map as the hero the game stopped being exciting; a first redesign put a small balloon on the map, in the sea. Salvador wanted the balloon back as the hero, the map kept for scale, and the site in English.
- **Options:** balloon and map in separate panels (before); balloon placed on the map at the TV's city; balloon as a foreground object with the route on a dim, faded map behind and a tether to it. For each tap: replay the trip at real speed once the TV hears of it, or light the whole route at once with the tail chasing toward the balloon.
- **Decision:** foreground balloon (color by fill, bounce per pump, tremble near the goal, confetti) over a dim map; the route is dim at rest and lights up with traffic; each tap is a trail, and the balloon reacts as soon as the tap arrives. All UI in English.
- **Why:** the TV only learns about a tap when it arrives. Replaying the trip afterwards would add a second latency to what the player feels and contradict the number on screen; a trail shows where the air went without lying about when.
- **Discarded:** the replay (doubles perceived latency); the balloon in the sea (reads as a dot on a map, not the thing you are inflating).

## 2026-11-27 — The server owns one room state; the phone is the TV's remote
- **Context:** Going from /play to the leaderboard reloaded the page, which created a new session and QR, while the phone stayed in the old one; PLAY AGAIN then started a round against nobody because the server acknowledged `game-start` without a TV. Each screen had its own state machine and the server only relayed events.
- **Options:** patch the relay (persist the session id, refuse game-start without a TV); move the whole state to the server and have both screens render it.
- **Decision:** a server-side room with a versioned state (view, round, balloon, last tap, board, presence); screens send intents (`view`, `play`, `pump`, `save-name`). The room code lives in the URL and sessionStorage; the views live inside /play; the phone's tabs and the TV's mouse move the same state. The server computes the balloon and the round time; screens share the math and a clock offset estimated from ping acks.
- **Why:** patches would keep two state machines that can drift again at the next edge case; one state removes the class of bug. It also makes scores trustworthy (the server times the round) and is relay-friendly: an extra hop only delays snapshots, and a client keeps the newest version.
- **Discarded:** the patched relay; scores posted by the TV (trivially spoofable); a phone-side map sheet (the TV's Network view replaces it).

## 2026-11-27 — Network map as the hero, city shared within the pair and on /dashboard
- **Context:** The first card was too small to notice; Salvador wants the route and the ping to be the most attractive thing on screen, and /dashboard to show human players with their live ping and location instead of agent tests.
- **Options:** keep each screen's location private to itself; share it only inside the TV ⇄ phone pair; share it in the pair and on the public dashboard.
- **Decision:** share city + edge inside the pair and on /dashboard, never the IP; agent scores and endpoints removed.
- **Why:** the full route (phone → edge → server → edge → TV) needs both ends, and the dashboard was explicitly asked to show location. City-level from a local DB, kept in memory only, is the smallest disclosure that delivers it.
- **Discarded:** a map library (still three-to-five points), CSS offset-path for packets (patchy on SVG; rAF + getPointAtLength works everywhere).

## 2026-11-26 — Network viewer: measured legs only, local GeoIP, baked SVG map
- **Context:** `/play` needed a card showing each screen's path to the server and its latency, for the portfolio demo.
- **Options:** (a) traceroute hops from the server; (b) only legs the app can measure (Socket.IO ping RTT). GeoIP via external API vs local DB-IP Lite file. Map via a map library vs inline SVG.
- **Decision:** (b) measured legs + a startup traceroute probe whose real result is shown; DB-IP Lite City read locally with `maxmind`; Natural Earth 110m outline baked once into a TS string, rendered as SVG.
- **Why:** Node can't read ICMP replies, Railway containers lack `CAP_NET_RAW` and filter ICMP, and a server→client trace loses the hops near the visitor anyway. A local DB keeps visitor IPs off third parties. The baked outline (~47 KB) avoids a map dependency.
- **Discarded:** simulated hops (dishonest); ip-api-style lookups (leak visitor IPs); Leaflet/d3-geo (heavy for three dots and two lines).

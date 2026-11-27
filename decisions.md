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

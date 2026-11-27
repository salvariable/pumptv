// Shapes exchanged by the network viewer and the dashboard. Shared by server.ts and the client.
// Locations are city-level from GeoIP; an IP address never leaves the server.

export interface NetPoint {
  label: string
  lat: number | null
  lon: number | null
}

export type EdgePoint = NetPoint & { id: string }

/** What the server tells one socket about its own path. */
export interface NetHello {
  self: {
    /** City/country from GeoIP, or null when the IP is private or the DB is missing. */
    geo: NetPoint | null
    geoStatus: 'ok' | 'private-ip' | 'no-db' | 'not-found'
  }
  edge: EdgePoint
  server: NetPoint & { region: string }
  hopByHop: { available: boolean; reason: string }
  attribution: string | null
}

export interface RttStats {
  mean: number
  p95: number
  last: number
  n: number
}

/** Relayed to the other screen of the same session (the TV and the phone that paired with it). */
export interface PeerStats extends RttStats {
  role: 'play' | 'controller'
  geo: NetPoint | null
  edge: EdgePoint
}

// ─── Dashboard ───────────────────────────────────────────────────────────────

export interface LiveScreen {
  key: string           // random, not the socket id
  pair: string          // random per session: groups a TV with its phone (never the session code)
  role: 'play' | 'controller'
  place: NetPoint | null
  edge: string
  rtt: RttStats | null
  since: number
  pumps: number
  games: number
}

export interface RecentVisit {
  role: 'play' | 'controller'
  place: string | null
  edge: string
  rttMean: number | null
  durationMs: number
  pumps: number
  games: number
  endedAt: number
}

export interface DashboardSnapshot {
  live: LiveScreen[]
  recent: RecentVisit[]
  totals: { games: number; screens: number; since: number }
  server: NetPoint & { region: string }
}

export interface HumanScore {
  name: string
  pumps: number
  timeMs: number
  place: string | null
  timestamp: number
}

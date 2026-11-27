// Shapes exchanged by the network viewer. Shared by server.ts and the client card.

export interface NetPoint {
  label: string
  lat: number | null
  lon: number | null
}

/** What the server tells one socket about its own path. Never about another player. */
export interface NetHello {
  self: {
    /** City/country from GeoIP, or null when the IP is private or the DB is missing. */
    geo: NetPoint | null
    geoStatus: 'ok' | 'private-ip' | 'no-db' | 'not-found'
  }
  edge: NetPoint & { id: string }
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

/** Latency only, relayed to the other screen of the same session. No IP, no location. */
export interface PeerStats extends RttStats {
  role: 'play' | 'controller'
}

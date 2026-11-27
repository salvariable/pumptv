// Static coordinates for Railway infrastructure, so the network card can place the
// server and the edge on the map without any lookup. Sources: docs.railway.com
// (deployments/regions, networking/edge-networking). Unknown codes render without a point.

export interface Place {
  label: string
  lat: number
  lon: number
}

// Deployment regions. RAILWAY_REPLICA_REGION may carry a zone suffix
// (e.g. "us-east4-eqdc4a"), so we match by prefix.
const REGIONS: Record<string, Place> = {
  'us-west2':        { label: 'California, US',  lat: 37.37, lon: -121.92 },
  'us-east4':        { label: 'Virginia, US',    lat: 39.04, lon: -77.49 },
  'europe-west4':    { label: 'Amsterdam, NL',   lat: 52.37, lon: 4.90 },
  'asia-southeast1': { label: 'Singapore, SG',   lat: 1.35,  lon: 103.82 },
}

// Edge POP IDs are an IATA city code plus a number ("iad1", "hnd1").
// Only the cities Railway is likely to route through are listed.
const POPS: Record<string, Place> = {
  iad: { label: 'Ashburn, US',      lat: 39.04,  lon: -77.49 },
  sjc: { label: 'San José, US',     lat: 37.36,  lon: -121.93 },
  sfo: { label: 'San Francisco, US', lat: 37.62, lon: -122.38 },
  lax: { label: 'Los Ángeles, US',  lat: 33.94,  lon: -118.41 },
  sea: { label: 'Seattle, US',      lat: 47.45,  lon: -122.31 },
  ord: { label: 'Chicago, US',      lat: 41.98,  lon: -87.90 },
  dfw: { label: 'Dallas, US',       lat: 32.90,  lon: -97.04 },
  atl: { label: 'Atlanta, US',      lat: 33.64,  lon: -84.43 },
  mia: { label: 'Miami, US',        lat: 25.80,  lon: -80.29 },
  ewr: { label: 'Nueva York, US',   lat: 40.69,  lon: -74.17 },
  yyz: { label: 'Toronto, CA',      lat: 43.68,  lon: -79.63 },
  mex: { label: 'Ciudad de México, MX', lat: 19.44, lon: -99.07 },
  qro: { label: 'Querétaro, MX',    lat: 20.62,  lon: -100.19 },
  gru: { label: 'São Paulo, BR',    lat: -23.43, lon: -46.47 },
  scl: { label: 'Santiago, CL',     lat: -33.39, lon: -70.79 },
  bog: { label: 'Bogotá, CO',       lat: 4.70,   lon: -74.15 },
  ams: { label: 'Ámsterdam, NL',    lat: 52.31,  lon: 4.76 },
  fra: { label: 'Fráncfort, DE',    lat: 50.03,  lon: 8.57 },
  lhr: { label: 'Londres, GB',      lat: 51.47,  lon: -0.45 },
  cdg: { label: 'París, FR',        lat: 49.01,  lon: 2.55 },
  mad: { label: 'Madrid, ES',       lat: 40.49,  lon: -3.57 },
  sin: { label: 'Singapur, SG',     lat: 1.36,   lon: 103.99 },
  hnd: { label: 'Tokio, JP',        lat: 35.55,  lon: 139.78 },
  nrt: { label: 'Tokio, JP',        lat: 35.77,  lon: 140.39 },
  hkg: { label: 'Hong Kong, HK',    lat: 22.31,  lon: 113.91 },
  syd: { label: 'Sídney, AU',       lat: -33.94, lon: 151.18 },
  bom: { label: 'Bombay, IN',       lat: 19.09,  lon: 72.87 },
}

export function regionPlace(region: string): Place | null {
  const key = Object.keys(REGIONS).find(k => region.startsWith(k))
  return key ? REGIONS[key] : null
}

export function popPlace(pop: string): Place | null {
  const code = pop.replace(/^railway\//, '').slice(0, 3).toLowerCase()
  return POPS[code] ?? null
}

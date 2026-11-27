// Server side of the network viewer: where a socket comes from (local GeoIP only),
// which Railway edge it entered through, where the server runs, and whether this
// container could trace hops at all. Nothing here calls an external API with a visitor's IP.

import { existsSync } from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import maxmind, { type CityResponse, type Reader } from 'maxmind'
import type { IncomingHttpHeaders } from 'http'
import type { NetHello } from '../src/lib/net-types'
import { popPlace, regionPlace } from './places'

const GEOIP_DB = process.env.GEOIP_DB ?? path.join(process.cwd(), 'data', 'dbip-city-lite.mmdb')
const ATTRIBUTION = 'IP Geolocation by DB-IP (db-ip.com), CC BY 4.0'

let geo: Reader<CityResponse> | null = null
let hopByHop: NetHello['hopByHop'] = { available: false, reason: 'probing…' }

export async function initNet() {
  if (existsSync(GEOIP_DB)) {
    try {
      geo = await maxmind.open<CityResponse>(GEOIP_DB)
      console.log(`[net] GeoIP loaded from ${GEOIP_DB}`)
    } catch (err) {
      console.error('[net] GeoIP failed to open:', err)
    }
  } else {
    console.log(`[net] GeoIP DB not found at ${GEOIP_DB} — run \`npm run geoip\``)
  }
  probeTraceroute().then(r => {
    hopByHop = r
    console.log(`[net] hop-by-hop: ${r.available ? 'available' : 'unavailable'} — ${r.reason}`)
  })
}

export function clientIp(headers: IncomingHttpHeaders, address: string): string {
  // Local dev only: pretend every visitor comes from this IP, to see the real map without deploying.
  if (process.env.DEV_CLIENT_IP && process.env.NODE_ENV !== 'production') return process.env.DEV_CLIENT_IP
  const fwd = headers['x-forwarded-for']
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim()
  const real = headers['x-real-ip']
  const ip = first || (Array.isArray(real) ? real[0] : real) || address
  return ip.replace(/^::ffff:/, '')
}

function isPrivate(ip: string): boolean {
  return ip === '::1' || ip === 'localhost'
    || /^(127|10)\./.test(ip)
    || /^192\.168\./.test(ip)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
    || /^169\.254\./.test(ip)
    || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip) // CGNAT
    || /^f[cd]/i.test(ip) || /^fe80/i.test(ip)
}

function lookup(ip: string): Pick<NetHello['self'], 'geo' | 'geoStatus'> {
  if (isPrivate(ip)) return { geo: null, geoStatus: 'private-ip' }
  if (!geo) return { geo: null, geoStatus: 'no-db' }
  const r = geo.get(ip)
  if (!r) return { geo: null, geoStatus: 'not-found' }
  const city = r.city?.names?.en
  const country = r.country?.iso_code ?? r.country?.names?.en
  return {
    geo: {
      label: [city, country].filter(Boolean).join(', ') || 'Unknown',
      lat: r.location?.latitude ?? null,
      lon: r.location?.longitude ?? null,
    },
    geoStatus: 'ok',
  }
}

export function placeFor(headers: IncomingHttpHeaders, address: string): string | null {
  return lookup(clientIp(headers, address)).geo?.label ?? null
}

export function serverPoint(): NetHello['server'] {
  const region = process.env.RAILWAY_REPLICA_REGION ?? 'local'
  const place = region === 'local' ? null : regionPlace(region)
  return { region, label: place?.label ?? region, lat: place?.lat ?? null, lon: place?.lon ?? null }
}

export function buildHello(headers: IncomingHttpHeaders, address: string): NetHello {
  const { geo: point, geoStatus } = lookup(clientIp(headers, address))

  const edgeHeader = headers['x-railway-edge']
  const edgeId = (Array.isArray(edgeHeader) ? edgeHeader[0] : edgeHeader) ?? 'local'
  const edgePlace = edgeId === 'local' ? null : popPlace(edgeId)

  return {
    self: { geo: point, geoStatus },
    edge: { id: edgeId, label: edgePlace?.label ?? edgeId, lat: edgePlace?.lat ?? null, lon: edgePlace?.lon ?? null },
    server: serverPoint(),
    hopByHop,
    attribution: geoStatus === 'ok' ? ATTRIBUTION : null,
  }
}

// ─── Hop-by-hop feasibility ──────────────────────────────────────────────────
// Node cannot read ICMP "time exceeded" replies, so hops need a system binary
// (tracepath / traceroute in UDP mode) and a network that lets those replies back.
// We run a 3-hop trace to 1.1.1.1 once at startup and only report what we saw.

function run(cmd: string, args: string[]): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise(resolve => {
    execFile(cmd, args, { timeout: 8000 }, (error, stdout, stderr) => {
      resolve({ ok: !error, out: String(stdout), err: error ? String(stderr || error.message) : '' })
    })
  })
}

async function probeTraceroute(): Promise<NetHello['hopByHop']> {
  const candidates: [string, string[]][] = [
    ['tracepath', ['-n', '-m', '3', '1.1.1.1']],
    ['traceroute', ['-n', '-m', '3', '-q', '1', '-w', '1', '1.1.1.1']],
  ]
  for (const [cmd, args] of candidates) {
    const r = await run(cmd, args)
    if (/ENOENT|not found/i.test(r.err)) continue
    const hopLines = r.out.split('\n').filter(l => /^\s*\d+[:?]?\s/.test(l))
    const answered = hopLines.filter(l => /\d+\.\d+\.\d+\.\d+/.test(l)).length
    if (answered > 0) {
      return { available: true, reason: `${cmd} got replies from ${answered}/${hopLines.length || 3} test hops` }
    }
    return { available: false, reason: `${cmd} exists but no hop replied (ICMP filtered)` }
  }
  return { available: false, reason: 'the container has neither tracepath nor traceroute' }
}

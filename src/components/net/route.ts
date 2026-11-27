// Turns "where am I, where is my pair, where is the server" into drawable geometry.
// A PUMP travels phone → (phone's edge) → server → (TV's edge) → TV; the map draws that
// route as an uplink half and a downlink half so each can be timed with its own RTT.

import type { EdgePoint, NetHello, NetPoint, PeerStats } from '@/lib/net-types'

export type NodeKind = 'phone' | 'tv' | 'edge' | 'server'

export interface RouteNode {
  key: string
  kinds: NodeKind[]
  title: string
  sub: string
  x: number
  y: number
  lat: number | null
  lon: number | null
}

export interface Route {
  /** 'geo' when we have real coordinates; 'schematic' in local dev or before GeoIP. */
  mode: 'geo' | 'schematic'
  up: RouteNode[]    // phone … server
  down: RouteNode[]  // server … TV
  nodes: RouteNode[] // unique nodes to render
  km: number | null
}

const TITLES: Record<NodeKind, string> = { phone: '📱 Phone', tv: '📺 TV', edge: 'Edge', server: '🖥️ Server' }

interface Stop { kind: NodeKind; id?: string; label: string; lat: number | null; lon: number | null }

function stop(kind: NodeKind, p: NetPoint | null | undefined, fallback: string, id?: string): Stop {
  return { kind, id, label: p?.label ?? fallback, lat: p?.lat ?? null, lon: p?.lon ?? null }
}

function titleFor(stops: Stop[]): string {
  const kinds = new Set(stops.map(s => s.kind))
  if (kinds.has('phone') && kinds.has('tv')) return '📱📺 Phone & TV'
  const parts: string[] = []
  for (const s of stops) {
    const t = s.kind === 'edge' ? `Edge ${s.id ?? ''}`.trim() : TITLES[s.kind]
    if (!parts.includes(t)) parts.push(t)
  }
  return parts.join(' · ')
}

function haversineKm(a: RouteNode, b: RouteNode): number {
  if (a.lat == null || a.lon == null || b.lat == null || b.lon == null) return 0
  const R = 6371, rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

export function buildRoute(role: 'play' | 'controller', hello: NetHello | null, peer: PeerStats | null): Route | null {
  if (!hello) return null
  const mine = { geo: hello.self.geo, edge: hello.edge }
  const theirs: { geo: NetPoint | null; edge: EdgePoint } | null = peer ? { geo: peer.geo, edge: peer.edge } : null
  const phone = role === 'controller' ? mine : theirs
  const tv = role === 'play' ? mine : theirs

  const stops: (Stop | null)[] = [
    phone ? stop('phone', phone.geo, 'local network') : null,
    phone && phone.edge.id !== 'local' ? stop('edge', phone.edge, phone.edge.id, phone.edge.id) : null,
    stop('server', hello.server, hello.server.label),
    tv && tv.edge.id !== 'local' ? stop('edge', tv.edge, tv.edge.id, tv.edge.id) : null,
    tv ? stop('tv', tv.geo, 'local network') : null,
  ]
  const serverIndex = stops.findIndex(s => s?.kind === 'server')
  const geoStops = stops.filter((s): s is Stop => !!s && s.lat != null && s.lon != null)
  const geo = hello.server.lat != null && geoStops.length >= 2

  // Place every stop: real projection, or a fixed arch for local dev.
  const placed: { stop: Stop; x: number; y: number; half: 'up' | 'down' | 'mid' }[] = []
  const present = stops.map((s, i) => ({ s, i })).filter(({ s }) => !!s && (!geo || (s.lat != null && s.lon != null)))
  // Every stop is placed within 180° of longitude of the server, so a Tokyo ⇄ California route
  // crosses the Pacific instead of going the long way around; x can then fall outside 0–360,
  // which is why the maps draw the land three times side by side (see WORLD_COPIES).
  const serverX = (hello.server.lon ?? 0) + 180
  const nearServer = (x: number) => x - 360 * Math.round((x - serverX) / 360)
  present.forEach(({ s, i }, k) => {
    const half = i < serverIndex ? 'up' : i > serverIndex ? 'down' : 'mid'
    if (geo) {
      placed.push({ stop: s!, x: nearServer(s!.lon! + 180), y: 90 - s!.lat!, half })
    } else {
      const t = present.length === 1 ? 0.5 : k / (present.length - 1)
      placed.push({ stop: s!, x: 40 + t * 280, y: 150 - Math.sin(t * Math.PI) * 100, half })
    }
  })

  // Merge consecutive stops that sit on the same spot (e.g. the edge in the server's city).
  const close = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) < 1.5 && Math.abs(a.y - b.y) < 1.5
  const nodes: RouteNode[] = []
  const nodeFor = (p: typeof placed[number]): RouteNode => {
    const found = nodes.find(n => close(n, p))
    if (found) {
      if (!found.kinds.includes(p.stop.kind)) found.kinds.push(p.stop.kind)
      ;(found as RouteNode & { stops: Stop[] }).stops.push(p.stop)
      return found
    }
    const n = { key: `n${nodes.length}`, kinds: [p.stop.kind], title: '', sub: p.stop.label, x: p.x, y: p.y, lat: p.stop.lat, lon: p.stop.lon, stops: [p.stop] }
    nodes.push(n)
    return n
  }
  const seq = placed.map(p => ({ node: nodeFor(p), half: p.half }))
  for (const n of nodes as (RouteNode & { stops: Stop[] })[]) {
    n.title = titleFor(n.stops)
    const labels = [...new Set(n.stops.map(s => s.label))]
    n.sub = labels.join(' / ')
  }

  const dedupe = (list: RouteNode[]) => list.filter((n, i) => i === 0 || n !== list[i - 1])
  const up = dedupe(seq.filter(p => p.half !== 'down').map(p => p.node))
  const down = dedupe(seq.filter(p => p.half !== 'up').map(p => p.node))

  let km: number | null = null
  if (geo) {
    km = 0
    for (const list of [up, down]) for (let i = 1; i < list.length; i++) km += haversineKm(list[i - 1], list[i])
  }

  return { mode: geo ? 'geo' : 'schematic', up, down, nodes, km }
}

/** Quadratic arc through the nodes, bulging to the left of travel, so the way back is a mirror arc. */
export function arcPath(list: RouteNode[]): string {
  if (list.length < 2) return ''
  let d = `M${list[0].x} ${list[0].y}`
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i]
    const dx = b.x - a.x, dy = b.y - a.y
    const len = Math.hypot(dx, dy)
    const bend = Math.min(0.22 * len, 25)
    const cx = (a.x + b.x) / 2 + (dy / (len || 1)) * bend
    const cy = (a.y + b.y) / 2 - (dx / (len || 1)) * bend
    d += ` Q${cx} ${cy} ${b.x} ${b.y}`
  }
  return d
}

/** x offsets for drawing the world outline three times, so routes unwrapped past ±180° still have land under them. */
export const WORLD_COPIES = [-360, 0, 360]

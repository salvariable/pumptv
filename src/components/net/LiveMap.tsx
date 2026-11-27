'use client'
import { WORLD_LAND_PATH } from '../world-land'
import type { DashboardSnapshot } from '@/lib/net-types'

/** Dashboard map: every screen online right now, each with a live line to the server. */
export function LiveMap({ snap }: { snap: DashboardSnapshot }) {
  const server = snap.server.lat != null && snap.server.lon != null
    ? { x: snap.server.lon + 180, y: 90 - snap.server.lat } : null

  // One dot per city; a TV and its phone in the same city share it.
  const spots = new Map<string, { x: number; y: number; label: string; count: number; ping: number | null }>()
  for (const s of snap.live) {
    if (s.place?.lat == null || s.place.lon == null) continue
    const k = `${s.place.lat.toFixed(1)},${s.place.lon.toFixed(1)}`
    const prev = spots.get(k)
    const ping = s.rtt?.last ?? null
    if (prev) { prev.count++; if (ping != null) prev.ping = Math.max(prev.ping ?? 0, ping) }
    else spots.set(k, { x: s.place.lon + 180, y: 90 - s.place.lat, label: s.place.label, count: 1, ping })
  }

  return (
    <svg viewBox="0 8 360 142" width="100%" style={{ display: 'block' }} role="img"
      aria-label={`${spots.size} ciudades en línea`}>
      <defs>
        <filter id="live-glow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="1.2" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <path d={WORLD_LAND_PATH} fill="rgba(129,140,248,0.10)" stroke="rgba(165,180,252,0.25)" strokeWidth={0.3} />
      {server && [...spots.values()].map((p, i) => {
        const dx = server.x - p.x, dy = server.y - p.y
        const len = Math.hypot(dx, dy) || 1
        const bend = Math.min(len * 0.2, 18)
        const d = `M${p.x} ${p.y} Q${(p.x + server.x) / 2 + (dy / len) * bend} ${(p.y + server.y) / 2 - (dx / len) * bend} ${server.x} ${server.y}`
        return (
          <g key={`l${i}`}>
            <path d={d} fill="none" stroke="#818cf8" strokeOpacity={0.25} strokeWidth={2} />
            <path d={d} fill="none" stroke="#a5b4fc" strokeWidth={0.6} strokeDasharray="2 2.5">
              <animate attributeName="stroke-dashoffset" from="0" to="-9" dur="0.8s" repeatCount="indefinite" />
            </path>
            <circle r={1} fill="#67e8f9" filter="url(#live-glow)">
              <animateMotion dur={`${Math.max(0.8, (p.ping ?? 100) / 1000 * 5)}s`} repeatCount="indefinite" path={d} />
            </circle>
          </g>
        )
      })}
      {[...spots.values()].map((p, i) => (
        <g key={`s${i}`}>
          <circle cx={p.x} cy={p.y} r={3} fill="#4ade80" opacity={0.15}>
            <animate attributeName="r" values="2;5;2" dur="2s" repeatCount="indefinite" />
          </circle>
          <circle cx={p.x} cy={p.y} r={1.4} fill="#4ade80" filter="url(#live-glow)" />
          <text x={p.x + 2.5} y={p.y - 2} fontSize={3.6} fill="#fff" stroke="#080810" strokeWidth={0.8} style={{ paintOrder: 'stroke' }}>
            {p.label}{p.count > 1 ? ` ×${p.count}` : ''}{p.ping != null ? ` · ${Math.round(p.ping)} ms` : ''}
          </text>
        </g>
      ))}
      {server && (
        <g>
          <circle cx={server.x} cy={server.y} r={2.4} fill="#080810" stroke="#f472b6" strokeWidth={0.8} />
          <circle cx={server.x} cy={server.y} r={1} fill="#f472b6" />
          <text x={server.x + 3} y={server.y + 4.5} fontSize={3.6} fill="#f9a8d4" stroke="#080810" strokeWidth={0.8} style={{ paintOrder: 'stroke' }}>
            servidor · {snap.server.label}
          </text>
        </g>
      )}
    </svg>
  )
}

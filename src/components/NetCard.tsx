'use client'
import { useState } from 'react'
import { useNetStats } from '@/lib/useNetStats'
import type { NetHello, RttStats } from '@/lib/net-types'
import { WorldMap, type MapPoint } from './WorldMap'

type Role = 'play' | 'controller'

const COLORS = { self: '#4ade80', edge: '#fbbf24', server: '#f472b6' }

function ms(n: number | undefined) {
  return n === undefined ? '—' : `${Math.round(n)} ms`
}

function geoText(h: NetHello | null): string {
  if (!h) return 'conectando…'
  switch (h.self.geoStatus) {
    case 'ok': return h.self.geo?.label ?? 'desconocido'
    case 'private-ip': return 'red local (IP privada)'
    case 'no-db': return 'sin base GeoIP en el servidor'
    case 'not-found': return 'IP no encontrada en GeoIP'
  }
}

/** Own location → edge → server, merging points that sit on the same spot. */
function mapPoints(h: NetHello | null, selfName: string): MapPoint[] {
  if (!h) return []
  const raw: (MapPoint | null)[] = [
    h.self.geo?.lat != null && h.self.geo.lon != null
      ? { key: 'self', label: selfName, lat: h.self.geo.lat, lon: h.self.geo.lon, color: COLORS.self } : null,
    h.edge.lat != null && h.edge.lon != null
      ? { key: 'edge', label: `edge ${h.edge.id}`, lat: h.edge.lat, lon: h.edge.lon, color: COLORS.edge } : null,
    h.server.lat != null && h.server.lon != null
      ? { key: 'server', label: 'servidor', lat: h.server.lat, lon: h.server.lon, color: COLORS.server } : null,
  ]
  const out: MapPoint[] = []
  for (const p of raw) {
    if (!p) continue
    const twin = out.find(o => Math.abs(o.lat - p.lat) < 1 && Math.abs(o.lon - p.lon) < 1)
    if (twin) twin.label = `${twin.label} + ${p.label}`
    else out.push(p)
  }
  return out
}

function Leg({ label, stats, note }: { label: string; stats: RttStats | null; note?: string }) {
  return (
    <div style={s.leg}>
      <span style={s.legLabel}>{label}</span>
      <span style={s.legValue}>{ms(stats?.mean)}</span>
      <span style={s.legSub}>{stats ? `p95 ${ms(stats.p95)} · n=${stats.n}` : note ?? 'sin datos'}</span>
    </div>
  )
}

type Net = ReturnType<typeof useNetStats>

function Body({ role, compact, net }: { role: Role; compact: boolean; net: Net }) {
  const { hello, own, peer } = net
  const phone = role === 'controller' ? own : peer
  const tv = role === 'play' ? own : peer
  const selfName = role === 'play' ? 'esta TV' : 'este celular'
  const points = mapPoints(hello, selfName)
  const isLocal = hello?.server.region === 'local'

  // One-way estimate of a PUMP press: half of each RTT (phone→server, then server→TV).
  const e2e = phone && tv
    ? { mean: (phone.mean + tv.mean) / 2, p95: (phone.p95 + tv.p95) / 2 }
    : null

  return (
    <>
      {points.length > 0 ? (
        <WorldMap points={points} height={compact ? 110 : 150} />
      ) : (
        <div style={s.mapEmpty}>
          {isLocal ? 'Modo local: TV, celular y servidor están en tu red; no hay nada que ubicar en el mapa.' : 'Sin coordenadas todavía.'}
        </div>
      )}

      <div style={s.route}>
        <Row dot={COLORS.self} k={role === 'play' ? 'Esta TV' : 'Este celular'} v={geoText(hello)} />
        <Row dot={COLORS.edge} k="Edge Railway" v={hello ? (hello.edge.id === 'local' ? 'local (sin edge)' : `${hello.edge.id} · ${hello.edge.label}`) : '…'} />
        <Row dot={COLORS.server} k="Servidor" v={hello ? (isLocal ? 'local' : `${hello.server.region} · ${hello.server.label}`) : '…'} />
      </div>

      <div style={s.legs}>
        <Leg label="Celular ↔ servidor (RTT)" stats={phone} note={role === 'play' ? 'esperando celular' : undefined} />
        <Leg label="Servidor ↔ TV (RTT)" stats={tv} note={role === 'controller' ? 'esperando TV' : undefined} />
      </div>
      <div style={s.e2e}>
        <span style={s.legLabel}>PUMP punta a punta ≈</span>
        <span style={{ ...s.legValue, color: '#fbbf24' }}>{ms(e2e?.mean)}</span>
        <span style={s.legSub}>{e2e ? `p95 ≈ ${ms(e2e.p95)} · ½ RTT cel + ½ RTT TV` : 'necesita ambas pantallas'}</span>
      </div>

      {!compact && (
        <p style={s.note}>
          Hop por hop: no se muestra. Solo hay tramos medibles desde la app (ping propio por Socket.IO cada 2 s, últimos 20).
          {hello && ` Prueba en el servidor: ${hello.hopByHop.reason}.`}
          {hello?.hopByHop.available && ' Aun así, el trazado iría del servidor hacia ti y los últimos saltos suelen filtrar ICMP.'}
        </p>
      )}
      <p style={s.privacy}>Solo ves tu propia ubicación y la del servidor; la otra pantalla solo recibe tu latencia.</p>
      {hello?.attribution && (
        <a href="https://db-ip.com" target="_blank" rel="noreferrer" style={s.attrib}>{hello.attribution}</a>
      )}
    </>
  )
}

function Row({ dot, k, v }: { dot: string; k: string; v: string }) {
  return (
    <div style={s.row}>
      <span style={{ ...s.dot, background: dot, boxShadow: `0 0 6px ${dot}` }} />
      <span style={s.rowKey}>{k}</span>
      <span style={s.rowVal}>{v}</span>
    </div>
  )
}

/** Full card beside the game on /play. */
export function NetCard() {
  const net = useNetStats()
  return (
    <aside style={s.card} aria-label="Visor de red">
      <Header />
      <Body role="play" compact={false} net={net} />
    </aside>
  )
}

/** Small pill on the controller that opens a bottom sheet with the same data. */
export function NetPill() {
  // Always mounted, so the phone keeps pinging and the TV gets its latency even with the sheet closed.
  const net = useNetStats()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button style={s.pill} onClick={() => setOpen(true)} aria-label="Abrir visor de red">
        <span style={{ ...s.dot, background: COLORS.self, boxShadow: `0 0 6px ${COLORS.self}` }} /> red · {ms(net.own?.mean)}
      </button>
      {open && (
        <div style={s.sheetBackdrop} onClick={() => setOpen(false)}>
          <div style={s.sheet} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <Header />
              <button style={s.close} onClick={() => setOpen(false)} aria-label="Cerrar">✕</button>
            </div>
            <Body role="controller" compact net={net} />
          </div>
        </div>
      )}
    </>
  )
}

function Header() {
  return (
    <div style={s.header}>
      <span style={s.title}>VISOR DE RED</span>
      <span style={s.live}><span style={{ ...s.dot, background: '#4ade80', width: 6, height: 6 }} /> en vivo</span>
    </div>
  )
}

const s: Record<string, React.CSSProperties> = {
  card: {
    width: 340,
    maxWidth: '100%',
    flexShrink: 0,
    alignSelf: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    padding: 16,
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid rgba(255,255,255,0.08)',
    borderRadius: 14,
    fontSize: 12,
    userSelect: 'text',
  },
  header: { display: 'flex', alignItems: 'center', gap: 10, flex: 1 },
  title: { fontSize: 11, fontWeight: 800, letterSpacing: 3, color: '#818cf8' },
  live: { display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, color: 'rgba(255,255,255,0.35)', letterSpacing: 1 },
  mapEmpty: {
    padding: '18px 14px',
    background: 'rgba(129,140,248,0.04)',
    borderRadius: 10,
    color: 'rgba(255,255,255,0.4)',
    lineHeight: 1.5,
    textAlign: 'center',
  },
  route: { display: 'flex', flexDirection: 'column', gap: 6 },
  row: { display: 'grid', gridTemplateColumns: '8px 92px minmax(0,1fr)', alignItems: 'center', gap: 8 },
  dot: { display: 'inline-block', width: 8, height: 8, borderRadius: '50%', flexShrink: 0 },
  rowKey: { color: 'rgba(255,255,255,0.4)' },
  rowVal: { color: 'rgba(255,255,255,0.85)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  legs: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 },
  leg: {
    display: 'flex', flexDirection: 'column', gap: 2, padding: 10, minWidth: 0,
    background: 'rgba(255,255,255,0.03)', borderRadius: 8,
  },
  e2e: {
    display: 'flex', flexDirection: 'column', gap: 2, padding: 10,
    background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.18)', borderRadius: 8,
  },
  legLabel: { fontSize: 10, color: 'rgba(255,255,255,0.45)', letterSpacing: 0.5 },
  legValue: { fontSize: 20, fontWeight: 800, color: '#fff', fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums' },
  legSub: { fontSize: 10, color: 'rgba(255,255,255,0.35)' },
  note: { fontSize: 10.5, lineHeight: 1.5, color: 'rgba(255,255,255,0.4)' },
  privacy: { fontSize: 10, lineHeight: 1.4, color: 'rgba(255,255,255,0.28)' },
  attrib: { fontSize: 10, color: 'rgba(129,140,248,0.7)', textDecoration: 'none' },
  pill: {
    position: 'fixed', right: 16, bottom: 'calc(16px + env(safe-area-inset-bottom))',
    display: 'flex', alignItems: 'center', gap: 6,
    padding: '6px 12px', fontSize: 11, letterSpacing: 2, textTransform: 'uppercase',
    color: 'rgba(255,255,255,0.6)', background: 'rgba(255,255,255,0.06)',
    border: '1px solid rgba(255,255,255,0.1)', borderRadius: 20, cursor: 'pointer',
    WebkitTapHighlightColor: 'transparent',
  },
  sheetBackdrop: {
    position: 'fixed', inset: 0, zIndex: 10, background: 'rgba(0,0,0,0.55)',
    display: 'flex', alignItems: 'flex-end',
  },
  sheet: {
    width: '100%', maxHeight: '85dvh', overflowY: 'auto',
    display: 'flex', flexDirection: 'column', gap: 12,
    padding: '16px 16px calc(16px + env(safe-area-inset-bottom))',
    background: '#0e0e1a', borderTop: '1px solid rgba(255,255,255,0.1)',
    borderRadius: '16px 16px 0 0', fontSize: 12,
    animation: 'fade-in 0.2s ease',
  },
  close: {
    background: 'none', border: 'none', color: 'rgba(255,255,255,0.5)',
    fontSize: 16, padding: 4, cursor: 'pointer',
  },
}

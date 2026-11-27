'use client'
import { useEffect, useState } from 'react'
import { getSocket } from '@/lib/socket'
import { LiveMap } from '@/components/net/LiveMap'
import type { DashboardSnapshot, LiveScreen } from '@/lib/net-types'
import type { BoardEntry } from '@/lib/room'

const ROLE = { play: '📺', controller: '📱' } as const

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s} s`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min`
  return `${Math.round(m / 60)} h`
}

function pingColor(ms: number | null | undefined) {
  if (ms == null) return 'rgba(255,255,255,0.3)'
  if (ms < 80) return '#4ade80'
  if (ms < 200) return '#fbbf24'
  return '#f87171'
}

export default function Dashboard() {
  const [snap, setSnap] = useState<DashboardSnapshot | null>(null)
  const [scores, setScores] = useState<BoardEntry[]>([])
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const socket = getSocket()
    const watch = () => socket.emit('dashboard:watch')
    const onUpdate = (s: DashboardSnapshot) => { setSnap(s); setNow(Date.now()) }
    watch()
    socket.on('connect', watch)
    socket.on('dashboard:update', onUpdate)

    const load = () => fetch('/api/scores').then(r => r.json()).then(setScores).catch(() => {})
    load()
    const t = setInterval(load, 10_000)
    return () => {
      socket.off('connect', watch)
      socket.off('dashboard:update', onUpdate)
      clearInterval(t)
    }
  }, [])

  const live = snap?.live ?? []
  const pings = live.map(s => s.rtt?.mean).filter((n): n is number => n != null)
  const avgPing = pings.length ? pings.reduce((a, b) => a + b, 0) / pings.length : null
  const countries = new Set(live.map(s => s.place?.label.split(', ').at(-1)).filter(Boolean))
  const pairs = new Map<string, LiveScreen[]>()
  for (const s of live) pairs.set(s.pair, [...(pairs.get(s.pair) ?? []), s])

  return (
    <div style={st.root}>
      <header style={st.header}>
        <span style={st.logo}>PUMP.TV</span>
        <span style={st.title}>DASHBOARD</span>
        <span style={st.live}><span style={st.dot} /> live</span>
        <a href="/play" style={st.play}>Play →</a>
      </header>

      <main style={st.main}>
        <div style={st.kpis}>
          <Kpi k="Online now" v={String(live.length)} sub={`${pairs.size} ${pairs.size === 1 ? 'room' : 'rooms'}`} />
          <Kpi k="Rounds won" v={String(snap?.totals.games ?? 0)} sub={snap ? `in the last ${ago(now - snap.totals.since)} (since the deploy)` : '…'} />
          <Kpi k="Average ping" v={avgPing != null ? `${Math.round(avgPing)} ms` : '—'} sub="RTT to the server, live" color={pingColor(avgPing)} />
          <Kpi k="Countries now" v={String(countries.size)} sub={snap ? `${snap.totals.screens} screens since the deploy` : '…'} />
        </div>

        <section style={st.card}>
          <h2 style={st.h2}>Who is playing</h2>
          <div style={st.mapWrap}>
            {snap ? <LiveMap snap={snap} /> : <p style={st.empty}>Connecting…</p>}
            {snap && live.length === 0 && <p style={st.mapEmpty}>No one online. Open <a href="/play" style={st.link}>/play</a> and scan the QR.</p>}
          </div>

          <table style={st.table}>
            <thead>
              <tr>
                <th style={st.th}></th><th style={st.th}>City</th><th style={st.th}>Edge</th>
                <th style={{ ...st.th, textAlign: 'right' }}>Ping now</th><th style={{ ...st.th, textAlign: 'right' }}>Mean · p95</th>
                <th style={{ ...st.th, textAlign: 'right' }}>Pumps</th><th style={{ ...st.th, textAlign: 'right' }}>Connected</th>
              </tr>
            </thead>
            <tbody>
              {[...pairs.values()].flatMap((group, gi) => group.map((s, i) => (
                <tr key={s.key} style={i === 0 && gi > 0 ? { borderTop: '1px solid rgba(255,255,255,0.08)' } : undefined}>
                  <td style={st.td}>{ROLE[s.role]}</td>
                  <td style={st.td}>{s.place?.label ?? 'private network'}</td>
                  <td style={{ ...st.td, ...st.mono }}>{s.edge}</td>
                  <td style={{ ...st.td, ...st.mono, textAlign: 'right', color: pingColor(s.rtt?.last), fontWeight: 800, fontSize: 16 }}>
                    {s.rtt ? `${Math.round(s.rtt.last)} ms` : '—'}
                  </td>
                  <td style={{ ...st.td, ...st.mono, textAlign: 'right' }}>{s.rtt ? `${Math.round(s.rtt.mean)} · ${Math.round(s.rtt.p95)}` : '—'}</td>
                  <td style={{ ...st.td, ...st.mono, textAlign: 'right' }}>{s.role === 'controller' ? s.pumps : '·'}</td>
                  <td style={{ ...st.td, textAlign: 'right' }}>{ago(now - s.since)}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </section>

        <div style={st.cols}>
          <section style={st.card}>
            <h2 style={st.h2}>Leaderboard</h2>
            {scores.length === 0 ? <p style={st.empty}>No one has inflated the balloon yet.</p> : (
              <ol style={st.list}>
                {scores.slice(0, 10).map((s, i) => (
                  <li key={`${s.timestamp}-${i}`} style={st.li}>
                    <span style={{ ...st.rank, color: i === 0 ? '#fbbf24' : 'rgba(255,255,255,0.35)' }}>{i + 1}</span>
                    <span style={st.initials}>{s.name}</span>
                    <span style={st.place}>{s.place ?? '—'}</span>
                    <span style={st.mono}>{(s.timeMs / 1000).toFixed(2)} s</span>
                    <span style={{ ...st.mono, color: 'rgba(255,255,255,0.4)' }}>{s.pumps} pumps</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section style={st.card}>
            <h2 style={st.h2}>Recent visits</h2>
            {!snap?.recent.length ? <p style={st.empty}>No visits since the last deploy.</p> : (
              <ol style={st.list}>
                {snap.recent.slice(0, 12).map((v, i) => (
                  <li key={i} style={{ ...st.li, gridTemplateColumns: '24px minmax(0,1fr) auto auto auto' }}>
                    <span>{ROLE[v.role]}</span>
                    <span style={st.place}>{v.place ?? 'private network'}</span>
                    <span style={{ ...st.mono, color: pingColor(v.rttMean) }}>{v.rttMean != null ? `${Math.round(v.rttMean)} ms` : '—'}</span>
                    <span style={{ ...st.mono, color: 'rgba(255,255,255,0.4)' }}>
                      {v.role === 'controller' ? `${v.pumps} pumps` : `${v.games} rounds`} · {ago(v.durationMs)}
                    </span>
                    <span style={{ color: 'rgba(255,255,255,0.3)' }}>{ago(now - v.endedAt)} ago</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <p style={st.foot}>
          Approximate location by city from a local GeoIP database; the IP is never stored or shown.
          Everything lives in memory and is wiped on every deploy. <a href="https://db-ip.com" target="_blank" rel="noreferrer" style={st.link}>IP Geolocation by DB-IP</a>, CC BY 4.0.
        </p>
      </main>
    </div>
  )
}

function Kpi({ k, v, sub, color }: { k: string; v: string; sub: string; color?: string }) {
  return (
    <div style={st.kpi}>
      <span style={st.kpiK}>{k}</span>
      <span style={{ ...st.kpiV, color: color ?? '#fff' }}>{v}</span>
      <span style={st.kpiSub}>{sub}</span>
    </div>
  )
}

const st: Record<string, React.CSSProperties> = {
  root: { minHeight: '100vh', background: '#080810', color: '#fff' },
  header: { display: 'flex', alignItems: 'center', gap: 14, padding: '16px 28px', borderBottom: '1px solid rgba(255,255,255,0.06)', flexWrap: 'wrap' },
  logo: { fontSize: 20, fontWeight: 800, letterSpacing: 3, color: '#818cf8' },
  title: { fontSize: 12, letterSpacing: 3, color: 'rgba(255,255,255,0.45)' },
  live: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'rgba(255,255,255,0.5)' },
  dot: { width: 8, height: 8, borderRadius: '50%', background: '#4ade80', boxShadow: '0 0 8px #4ade80', animation: 'pulse-glow 2s infinite' },
  play: { marginLeft: 'auto', fontSize: 13, fontWeight: 700, color: '#818cf8', textDecoration: 'none' },
  main: { maxWidth: 1180, margin: '0 auto', padding: '24px 16px 48px', display: 'flex', flexDirection: 'column', gap: 20 },
  kpis: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 },
  kpi: { display: 'flex', flexDirection: 'column', gap: 4, padding: '16px 18px', borderRadius: 14, background: 'rgba(255,255,255,0.035)', border: '1px solid rgba(255,255,255,0.07)' },
  kpiK: { fontSize: 11, letterSpacing: 2, textTransform: 'uppercase', color: 'rgba(255,255,255,0.45)' },
  kpiV: { fontSize: 34, fontWeight: 900, fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums' },
  kpiSub: { fontSize: 12, color: 'rgba(255,255,255,0.4)' },
  card: { padding: 20, borderRadius: 16, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)', minWidth: 0, overflowX: 'auto' },
  h2: { fontSize: 13, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase', color: 'rgba(255,255,255,0.7)', marginBottom: 14 },
  mapWrap: { position: 'relative', borderRadius: 12, overflow: 'hidden', background: 'radial-gradient(ellipse at 50% 40%, #12122a 0%, #080810 75%)', border: '1px solid rgba(129,140,248,0.18)', marginBottom: 16 },
  mapEmpty: { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, color: 'rgba(255,255,255,0.5)', fontSize: 14 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th: { textAlign: 'left', fontWeight: 600, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', color: 'rgba(255,255,255,0.4)', padding: '6px 8px' },
  td: { padding: '8px', color: 'rgba(255,255,255,0.85)', whiteSpace: 'nowrap' },
  mono: { fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums' },
  cols: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 20 },
  list: { listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 },
  li: { display: 'grid', gridTemplateColumns: '24px 48px minmax(0,1fr) auto auto', alignItems: 'center', gap: 10, fontSize: 13 },
  rank: { fontWeight: 900, fontFamily: 'monospace' },
  initials: { fontWeight: 900, letterSpacing: 2, fontFamily: 'monospace' },
  place: { color: 'rgba(255,255,255,0.65)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  empty: { color: 'rgba(255,255,255,0.4)', fontSize: 13, padding: '8px 0' },
  link: { color: '#818cf8', textDecoration: 'none' },
  foot: { fontSize: 11.5, color: 'rgba(255,255,255,0.35)', lineHeight: 1.6 },
}

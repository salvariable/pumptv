'use client'
import { useMemo } from 'react'
import { clockOffsetMs } from '@/lib/socket'
import { useNetStats } from '@/lib/useNetStats'
import { buildRoute } from './route'
import { COLORS, MIN_LEG_MS, RouteMap, SLOWMO } from './RouteMap'

type Net = ReturnType<typeof useNetStats>

const PAD = { top: 130, right: 150, bottom: 64, left: 70 }

const ms = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n)}`)
const km = (n: number) => `${Math.round(n).toLocaleString('en-US')} km`

/**
 * The Network view on the TV: a live map of the route a tap takes, slowed down so each leg
 * can be seen, the latency on top of it, and the raw numbers underneath for people who want them.
 */
export function NetworkView({ net, taps }: { net: Net; taps: number }) {
  const { hello, own, peer, seq, transport } = net
  const route = useMemo(() => buildRoute('play', hello, peer), [hello, peer])
  const phone = peer
  const tv = own
  const up = phone ? phone.mean / 2 : null
  const down = tv ? tv.mean / 2 : null
  const e2e = up != null && down != null ? up + down : null
  const e2eP95 = phone && tv ? (phone.p95 + tv.p95) / 2 : null
  // Legs shorter than MIN_LEG_MS / SLOWMO are stretched to stay visible, so the factor is no longer exact.
  const exactSlowmo = [up, down].every(v => v == null || v * SLOWMO >= MIN_LEG_MS)
  const fiberMs = route?.km ? route.km / 200 : null // light in fiber ≈ 200 km per ms
  const offset = clockOffsetMs()

  const serverText = hello ? (hello.server.region === 'local' ? 'local server' : `${hello.server.region} · ${hello.server.label}`) : '…'
  const edges = [...new Set([hello?.edge.id, peer?.edge.id].filter((e): e is string => !!e && e !== 'local'))]

  return (
    <section style={s.hero} aria-label="Network view">
      <div style={{ ...s.mapBox, ...s.mapHero }}>
        {route && (
          <RouteMap route={route} pad={PAD} pumps={taps} pingSeq={seq} pingFrom="tv" timings={{ up, down }} />
        )}

        <div style={s.overlayTL}>
          <div style={s.kicker}>{e2e != null ? 'YOUR TAP, END TO END' : 'PING'}</div>
          <div style={s.bigRow}>
            <span key={taps} style={{ ...s.big, fontSize: 72, animation: taps ? 'ping-flash 0.35s ease-out' : undefined }}>
              {ms(e2e ?? own?.mean)}
            </span>
            <span style={{ ...s.bigUnit, fontSize: 26 }}>ms</span>
          </div>
          <div style={s.caption}>
            {e2e != null ? 'how long a tap takes from your phone to the TV' : 'round trip TV ⇄ server · connect your phone'}
          </div>
        </div>
        <div style={s.overlayTR}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <span key={taps} style={{ ...s.pumps, fontSize: 48, animation: taps ? 'pump-flash 0.25s ease-out' : undefined }}>{taps}</span>
            <span style={s.kicker}>TAPS</span>
          </div>
        </div>

        {/* Legend chips along the bottom of the map */}
        <div style={s.overlayBottom}>
          <Chip color={COLORS.up} label="📱 → server" value={up} />
          <Chip color={COLORS.down} label="server → 📺" value={down} />
          {route?.km ? <Chip color="rgba(255,255,255,0.5)" label="distance" text={km(route.km)} /> : null}
        </div>
      </div>

      {/* For people who read RTT tables */}
      <div style={s.infra}>
        <Stat k="Phone RTT" v={phone ? `${ms(phone.mean)} ms` : '—'} sub={phone ? `p95 ${ms(phone.p95)} · n=${phone.n}` : 'waiting'} />
        <Stat k="TV RTT" v={tv ? `${ms(tv.mean)} ms` : '—'} sub={tv ? `p95 ${ms(tv.p95)} · n=${tv.n}` : 'waiting'} />
        <Stat k="End to end" v={e2e != null ? `${ms(e2e)} ms` : '—'} sub={e2eP95 != null ? `p95 ≈ ${ms(e2eP95)} · ½+½ RTT` : '½ phone RTT + ½ TV RTT'} accent />
        <Stat k="Physical minimum" v={fiberMs ? `${ms(fiberMs)} ms` : '—'} sub={fiberMs ? 'light in fiber, straight line' : 'no coordinates'} />
        <Stat k="Clock offset" v={offset != null ? `${offset > 0 ? '+' : ''}${ms(offset)} ms` : '—'} sub="TV vs server, NTP-style" />
      </div>

      <div style={s.meta}>
        <span>{edges.length ? `edge ${edges.join(' / ')}` : 'no edge (local)'}</span>
        <span>·</span><span>{serverText}</span>
        <span>·</span><span>{transport}</span>
        <span>·</span><span>ping every 2 s, last 20</span>
        <span>·</span><span>{exactSlowmo ? `animation ${SLOWMO}× slower` : 'animation slowed down so you can see it'}</span>
      </div>

      <p style={s.note}>
        Hop by hop is not shown: only the legs the app can measure.
        {hello && ` Test on the server: ${hello.hopByHop.reason}.`}
        {' '}Your city (never your IP) is shared with your TV and shows on /dashboard.
        {hello?.attribution && <> <a href="https://db-ip.com" target="_blank" rel="noreferrer" style={s.attrib}>{hello.attribution}</a></>}
      </p>
    </section>
  )
}

function Chip({ color, label, value, text }: { color: string; label: string; value?: number | null; text?: string }) {
  return (
    <span style={s.chip}>
      <span style={{ width: 14, height: 3, borderRadius: 2, background: color, boxShadow: `0 0 8px ${color}` }} />
      <span style={{ color: 'rgba(255,255,255,0.6)' }}>{label}</span>
      <strong style={{ fontFamily: 'monospace' }}>{text ?? (value == null ? '—' : `≈${Math.round(value)} ms`)}</strong>
    </span>
  )
}

function Stat({ k, v, sub, accent }: { k: string; v: string; sub: string; accent?: boolean }) {
  return (
    <div style={{ ...s.stat, ...(accent ? s.statAccent : {}) }}>
      <span style={s.statK}>{k}</span>
      <span style={{ ...s.statV, color: accent ? COLORS.pump : '#fff' }}>{v}</span>
      <span style={s.statSub}>{sub}</span>
    </div>
  )
}

const s: Record<string, React.CSSProperties> = {
  hero: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, height: '100%', userSelect: 'text' },
  mapBox: {
    position: 'relative', overflow: 'hidden', borderRadius: 18,
    background: 'radial-gradient(ellipse at 50% 40%, #12122a 0%, #080810 75%)',
    border: '1px solid rgba(129,140,248,0.22)',
    boxShadow: '0 0 60px rgba(99,102,241,0.12), inset 0 0 80px rgba(0,0,0,0.6)',
  },
  mapHero: { flex: 1, minHeight: 380 },
  overlayTL: { position: 'absolute', top: 18, left: 22, pointerEvents: 'none', maxWidth: '60%' },
  overlayTR: { position: 'absolute', top: 18, right: 22, pointerEvents: 'none' },
  overlayBottom: {
    position: 'absolute', left: 0, right: 0, bottom: 0, padding: '28px 16px 12px',
    display: 'flex', flexWrap: 'wrap', gap: 8, pointerEvents: 'none',
    background: 'linear-gradient(transparent, rgba(8,8,16,0.85))',
  },
  kicker: { fontSize: 11, fontWeight: 800, letterSpacing: 3, color: 'rgba(255,255,255,0.55)' },
  bigRow: { display: 'flex', alignItems: 'baseline', gap: 6 },
  big: {
    display: 'inline-block', fontWeight: 900, lineHeight: 1, color: COLORS.pump, fontFamily: 'monospace',
    fontVariantNumeric: 'tabular-nums', textShadow: '0 0 30px rgba(251,191,36,0.55)',
  },
  bigUnit: { fontWeight: 800, color: 'rgba(251,191,36,0.7)', fontFamily: 'monospace' },
  caption: { fontSize: 12.5, color: 'rgba(255,255,255,0.65)', marginTop: 4, textShadow: '0 1px 6px #000' },
  pumps: {
    display: 'inline-block', fontWeight: 900, lineHeight: 1, color: '#fff', fontFamily: 'monospace',
    fontVariantNumeric: 'tabular-nums', textShadow: '0 0 24px rgba(129,140,248,0.8)',
  },
  chip: {
    display: 'inline-flex', alignItems: 'center', gap: 7, padding: '5px 10px', fontSize: 12,
    background: 'rgba(8,8,16,0.75)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 20, color: '#fff',
  },
  infra: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 },
  stat: { display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 12px', borderRadius: 10, background: 'rgba(255,255,255,0.035)', border: '1px solid rgba(255,255,255,0.06)', minWidth: 0 },
  statAccent: { background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.2)' },
  statK: { fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', color: 'rgba(255,255,255,0.45)' },
  statV: { fontSize: 20, fontWeight: 800, fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums' },
  statSub: { fontSize: 10.5, color: 'rgba(255,255,255,0.4)', fontFamily: 'monospace' },
  meta: { display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11, fontFamily: 'monospace', color: 'rgba(255,255,255,0.4)' },
  note: { fontSize: 11, lineHeight: 1.5, color: 'rgba(255,255,255,0.35)' },
  attrib: { color: 'rgba(129,140,248,0.8)', textDecoration: 'none' },
}

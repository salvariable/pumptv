'use client'
import { useMemo, useState } from 'react'
import { useNetStats } from '@/lib/useNetStats'
import { buildRoute } from './route'
import { COLORS, MIN_LEG_MS, RouteMap, SLOWMO } from './RouteMap'

type Role = 'play' | 'controller'
type Net = ReturnType<typeof useNetStats>

const PAD_HERO = { top: 130, right: 150, bottom: 64, left: 70 }
const PAD_SHEET = { top: 24, right: 130, bottom: 24, left: 30 }

const ms = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n)}`)
const km = (n: number) => `${Math.round(n).toLocaleString('es')} km`

/**
 * The network view: a live map of the route a PUMP takes, the latency right on top of it,
 * and the raw numbers underneath for people who want them.
 */
function Panel({ role, pumps, net, variant }: { role: Role; pumps: number; net: Net; variant: 'hero' | 'sheet' }) {
  const { hello, own, peer, seq, transport } = net
  const route = useMemo(() => buildRoute(role, hello, peer), [role, hello, peer])
  const phone = role === 'controller' ? own : peer
  const tv = role === 'play' ? own : peer
  const up = phone ? phone.mean / 2 : null
  const down = tv ? tv.mean / 2 : null
  const e2e = up != null && down != null ? up + down : null
  const e2eP95 = phone && tv ? (phone.p95 + tv.p95) / 2 : null
  const hero = variant === 'hero'
  // Legs shorter than MIN_LEG_MS / SLOWMO are stretched to stay visible, so the factor is no longer exact.
  const exactSlowmo = [up, down].every(v => v == null || v * SLOWMO >= MIN_LEG_MS)
  const fiberMs = route?.km ? route.km / 200 : null // light in fiber ≈ 200 km per ms

  const serverText = hello ? (hello.server.region === 'local' ? 'servidor local' : `${hello.server.region} · ${hello.server.label}`) : '…'
  const edges = [...new Set([hello?.edge.id, peer?.edge.id].filter((e): e is string => !!e && e !== 'local'))]

  const headline = (
    <div>
      <div style={s.kicker}>{e2e != null ? 'PING DE TU TOQUE' : 'PING'}</div>
      <div style={s.bigRow}>
        <span key={pumps} style={{ ...s.big, fontSize: hero ? 72 : 44, animation: pumps ? 'ping-flash 0.35s ease-out' : undefined }}>
          {ms(e2e ?? own?.mean)}
        </span>
        <span style={{ ...s.bigUnit, fontSize: hero ? 26 : 18 }}>ms</span>
      </div>
      <div style={s.caption}>
        {e2e != null
          ? 'lo que tarda un PUMP del celular a la tele'
          : role === 'play' ? 'ida y vuelta tele ⇄ servidor · conecta el celular' : 'ida y vuelta celular ⇄ servidor · abre la tele'}
      </div>
    </div>
  )
  const pumpCount = (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
      <span key={pumps} style={{ ...s.pumps, fontSize: hero ? 48 : 30, animation: pumps ? 'pump-flash 0.25s ease-out' : undefined }}>{pumps}</span>
      <span style={s.kicker}>PUMPS</span>
    </div>
  )
  const chips = (
    <>
      <Chip color={COLORS.up} label="📱 → servidor" value={up} />
      <Chip color={COLORS.down} label="servidor → 📺" value={down} />
      {route?.km ? <Chip color="rgba(255,255,255,0.5)" label="recorrido" text={km(route.km)} /> : null}
    </>
  )

  return (
    <section style={hero ? s.hero : s.sheetPanel} aria-label="Visor de red">
      {!hero && <div style={s.sheetHead}>{headline}{pumpCount}</div>}
      <div style={{ ...s.mapBox, ...(hero ? s.mapHero : s.mapSheet) }}>
        {route && (
          <RouteMap
            route={route}
            pad={hero ? PAD_HERO : PAD_SHEET}
            pumps={pumps}
            pingSeq={seq}
            pingFrom={role === 'controller' ? 'phone' : 'tv'}
            timings={{ up, down }}
          />
        )}

        {hero && <div style={s.overlayTL}>{headline}</div>}
        {hero && <div style={s.overlayTR}>{pumpCount}</div>}

        {/* Legend chips along the bottom of the map */}
        {hero && <div style={s.overlayBottom}>{chips}</div>}
      </div>
      {!hero && <div style={s.chipsRow}>{chips}</div>}

      {/* For people who read RTT tables */}
      <div style={s.infra}>
        <Stat k="RTT celular" v={phone ? `${ms(phone.mean)} ms` : '—'} sub={phone ? `p95 ${ms(phone.p95)} · n=${phone.n}` : 'esperando'} />
        <Stat k="RTT tele" v={tv ? `${ms(tv.mean)} ms` : '—'} sub={tv ? `p95 ${ms(tv.p95)} · n=${tv.n}` : 'esperando'} />
        <Stat k="Punta a punta" v={e2e != null ? `${ms(e2e)} ms` : '—'} sub={e2eP95 != null ? `p95 ≈ ${ms(e2eP95)} · ½+½ RTT` : '½ RTT cel + ½ RTT tele'} accent />
        {hero && <Stat k="Mínimo físico" v={fiberMs ? `${ms(fiberMs)} ms` : '—'} sub={fiberMs ? 'luz en fibra, línea recta' : 'sin coordenadas'} />}
      </div>

      <div style={s.meta}>
        <span>{edges.length ? `edge ${edges.join(' / ')}` : 'sin edge (local)'}</span>
        <span>·</span><span>{serverText}</span>
        <span>·</span><span>{transport}</span>
        <span>·</span><span>ping cada 2 s, últimos 20</span>
        <span>·</span><span>{exactSlowmo ? `animación ${SLOWMO}× más lenta` : 'animación ralentizada para que se vea'}</span>
      </div>

      {hero && (
        <p style={s.note}>
          Hop por hop no se muestra: solo tramos medibles desde la app.
          {hello && ` Prueba en el servidor: ${hello.hopByHop.reason}.`}
          {' '}Tu ciudad (nunca tu IP) se comparte con tu tele y aparece en /dashboard.
          {hello?.attribution && <> <a href="https://db-ip.com" target="_blank" rel="noreferrer" style={s.attrib}>{hello.attribution}</a></>}
        </p>
      )}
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

/** Hero panel beside the game on /play. */
export function NetPanel({ pumps }: { pumps: number }) {
  const net = useNetStats()
  return <Panel role="play" pumps={pumps} net={net} variant="hero" />
}

/** Controller: a pill with the live ping that opens the same view in a bottom sheet. */
export function NetPill({ pumps }: { pumps: number }) {
  // Always mounted, so the phone keeps pinging and the TV gets its latency even with the sheet closed.
  const net = useNetStats()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button style={s.pill} onClick={() => setOpen(true)} aria-label="Abrir visor de red">
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#4ade80', boxShadow: '0 0 6px #4ade80' }} />
        ping {ms(net.own?.mean)} ms · ver mapa
      </button>
      {open && (
        <div style={s.backdrop} onClick={() => setOpen(false)}>
          <div style={s.sheet} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
              <span style={s.sheetTitle}>VISOR DE RED</span>
              <button style={s.close} onClick={() => setOpen(false)} aria-label="Cerrar">✕</button>
            </div>
            <Panel role="controller" pumps={pumps} net={net} variant="sheet" />
          </div>
        </div>
      )}
    </>
  )
}

const s: Record<string, React.CSSProperties> = {
  hero: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, height: '100%', userSelect: 'text' },
  sheetPanel: { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 },
  mapBox: {
    position: 'relative', overflow: 'hidden', borderRadius: 18,
    background: 'radial-gradient(ellipse at 50% 40%, #12122a 0%, #080810 75%)',
    border: '1px solid rgba(129,140,248,0.22)',
    boxShadow: '0 0 60px rgba(99,102,241,0.12), inset 0 0 80px rgba(0,0,0,0.6)',
  },
  mapHero: { flex: 1, minHeight: 380 },
  mapSheet: { height: 320 },
  overlayTL: { position: 'absolute', top: 18, left: 22, pointerEvents: 'none', maxWidth: '60%' },
  overlayTR: { position: 'absolute', top: 18, right: 22, pointerEvents: 'none' },
  sheetHead: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  chipsRow: { display: 'flex', flexWrap: 'wrap', gap: 6 },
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
  pill: {
    position: 'fixed', right: 16, bottom: 'calc(16px + env(safe-area-inset-bottom))',
    display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', fontSize: 13, fontWeight: 700,
    color: '#fff', background: 'rgba(99,102,241,0.18)', border: '1px solid rgba(129,140,248,0.5)',
    borderRadius: 24, cursor: 'pointer', boxShadow: '0 0 24px rgba(99,102,241,0.35)', WebkitTapHighlightColor: 'transparent',
  },
  backdrop: { position: 'fixed', inset: 0, zIndex: 10, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'flex-end' },
  sheet: {
    width: '100%', maxHeight: '92dvh', overflowY: 'auto', padding: '16px 14px calc(16px + env(safe-area-inset-bottom))',
    background: '#0b0b18', borderTop: '1px solid rgba(129,140,248,0.3)', borderRadius: '18px 18px 0 0', animation: 'fade-in 0.2s ease',
  },
  sheetTitle: { flex: 1, fontSize: 11, fontWeight: 800, letterSpacing: 3, color: '#818cf8' },
  close: { background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', fontSize: 18, padding: 4, cursor: 'pointer' },
}

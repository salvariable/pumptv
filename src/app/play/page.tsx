'use client'
import { QRCodeSVG } from 'qrcode.react'
import { GameScene } from '@/components/GameScene'
import { NetworkView } from '@/components/net/NetworkView'
import { forgetRoom, useRoom } from '@/lib/useRoom'
import { useNetStats } from '@/lib/useNetStats'
import type { RoomState, View } from '@/lib/room'

const TABS: [View, string][] = [['game', 'Play'], ['leaderboard', 'Leaderboard'], ['network', 'Network']]

/**
 * The TV. One page for the whole visit: the views (game, leaderboard, network) are part of the
 * room's state, so the phone and the mouse move the same thing and neither screen falls behind.
 */
export default function PlayScreen() {
  const { state, roomId, status, send } = useRoom('tv')
  const net = useNetStats(!!state?.phone)

  if (status === 'replaced') {
    return (
      <div style={s.full}>
        <p style={s.fullTitle}>This room is open on another screen</p>
        <p style={s.fullSub}>Your phone follows the newest TV.</p>
        <button style={s.fullBtn} onClick={() => { forgetRoom(); window.location.href = '/play' }}>Start a new room</button>
      </div>
    )
  }

  const locked = state?.game.phase === 'countdown' || state?.game.phase === 'playing'

  return (
    <div style={s.root}>
      <header style={s.header}>
        <span style={s.logo}>PUMP.TV</span>
        {roomId && <span style={s.code}>ROOM <strong>{roomId}</strong></span>}
        {state?.phone && <span style={s.presence}><span style={s.dot} /> phone connected</span>}
        <nav style={s.tabs} aria-label="Views">
          {TABS.map(([view, label]) => (
            <button
              key={view}
              style={{ ...s.tab, ...(state?.view === view ? s.tabOn : {}), ...(locked ? s.tabLocked : {}) }}
              aria-pressed={state?.view === view}
              disabled={!state || locked}
              onClick={() => send({ type: 'view', view })}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      <main style={s.stage}>
        {state && <GameScene state={state} net={net} onPlay={() => send({ type: 'play' })} />}
        {state && !state.phone && roomId && <Pairing roomId={roomId} rejoin={state.game.phase !== 'lobby'} />}
        {state?.view === 'leaderboard' && <Leaderboard state={state} />}
        {state?.view === 'network' && (
          <div style={s.network}><NetworkView net={net} taps={state.tap?.seq ?? 0} /></div>
        )}
        {!state && <p style={s.loading}>Opening your room…</p>}
      </main>
    </div>
  )
}

function Pairing({ roomId, rejoin }: { roomId: string; rejoin: boolean }) {
  const url = `${window.location.origin}/controller/${roomId}`
  return (
    <div style={s.pair}>
      <div style={s.qr}>
        <QRCodeSVG value={url} size={180} bgColor="transparent" fgColor="#ffffff" level="M" />
      </div>
      <div style={s.pairText}>
        <p style={s.pairTitle}>{rejoin ? 'Your phone disconnected' : 'Scan with your phone'}</p>
        <p style={s.pairSub}>{rejoin ? 'Reopen its tab or scan again: the round is still here.' : 'Your phone becomes the pump.'}</p>
        <p style={s.pairCode}>{roomId}</p>
        <p style={s.pairHint}>{window.location.host}/controller/{roomId}</p>
      </div>
    </div>
  )
}

function Leaderboard({ state }: { state: RoomState }) {
  const mine = state.game.saved?.timestamp
  return (
    <aside style={s.sheet} aria-label="Leaderboard">
      <h2 style={s.sheetTitle}>Leaderboard</h2>
      <p style={s.sheetSub}>Fastest inflations since the last deploy</p>
      {state.board.length === 0 ? (
        <p style={s.empty}>No one has inflated the balloon yet.</p>
      ) : (
        <ol style={s.board}>
          {state.board.map((e, i) => {
            const me = e.timestamp === mine
            return (
              <li key={`${e.timestamp}-${i}`} style={{ ...s.row, ...(me ? s.rowMe : {}) }}>
                <span style={{ ...s.rank, color: i === 0 ? '#fbbf24' : me ? '#fbbf24' : 'rgba(255,255,255,0.35)' }}>{i + 1}</span>
                <span style={s.initials}>{e.name}</span>
                <span style={s.place}>{e.place ?? '—'}</span>
                <span style={s.time}>{(e.timeMs / 1000).toFixed(2)} s</span>
              </li>
            )
          })}
        </ol>
      )}
      {state.game.saved && state.game.saved.rank > state.board.length && (
        <p style={s.sheetSub}>You: #{state.game.saved.rank}</p>
      )}
      <p style={s.sheetHint}>Press PLAY on your phone for another round</p>
    </aside>
  )
}

const mono = 'ui-monospace, Menlo, monospace'
const s: Record<string, React.CSSProperties> = {
  root: { display: 'flex', flexDirection: 'column', height: '100dvh', background: '#080810', color: '#fff', userSelect: 'none', overflow: 'hidden' },
  header: { display: 'flex', alignItems: 'center', gap: 16, padding: '14px 28px', borderBottom: '1px solid rgba(255,255,255,0.06)', flexWrap: 'wrap', zIndex: 2 },
  logo: { fontSize: 20, fontWeight: 800, letterSpacing: 3, color: '#818cf8' },
  code: { fontSize: 12, letterSpacing: 2, color: 'rgba(255,255,255,0.45)', background: 'rgba(255,255,255,0.05)', padding: '4px 12px', borderRadius: 20 },
  presence: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'rgba(255,255,255,0.5)' },
  dot: { width: 8, height: 8, borderRadius: '50%', background: '#4ade80', boxShadow: '0 0 8px #4ade80' },
  tabs: { marginLeft: 'auto', display: 'flex', gap: 4, padding: 3, borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' },
  tab: { padding: '7px 14px', fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.55)', background: 'none', border: 'none', borderRadius: 9, cursor: 'pointer' },
  tabOn: { background: 'rgba(129,140,248,0.22)', color: '#fff' },
  tabLocked: { cursor: 'default', opacity: 0.5 },
  stage: { position: 'relative', flex: 1, minHeight: 0 },
  loading: { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.35)' },
  network: { position: 'absolute', inset: 0, padding: '18px 28px 22px', background: '#080810', overflowY: 'auto', animation: 'fade-in 0.25s ease' },
  pair: { position: 'absolute', left: '5%', top: '50%', transform: 'translateY(-50%)', display: 'flex', alignItems: 'center', gap: 28, padding: 24, borderRadius: 20, background: 'rgba(11,11,22,0.88)', border: '1px solid rgba(255,255,255,0.1)', boxShadow: '0 20px 60px rgba(0,0,0,0.5)', animation: 'fade-in 0.4s ease' },
  qr: { padding: 14, borderRadius: 14, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' },
  pairText: { display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 280 },
  pairTitle: { fontSize: 26, fontWeight: 800 },
  pairSub: { fontSize: 15, color: 'rgba(255,255,255,0.6)' },
  pairCode: { marginTop: 10, fontSize: 34, fontWeight: 800, letterSpacing: 8, color: '#818cf8', fontFamily: mono },
  pairHint: { fontSize: 12, color: 'rgba(255,255,255,0.35)' },
  sheet: { position: 'absolute', top: 0, right: 0, bottom: 0, width: 'min(44%, 520px)', padding: '28px 32px', display: 'flex', flexDirection: 'column', gap: 10, background: 'rgba(14,14,26,0.96)', borderLeft: '1px solid rgba(255,255,255,0.08)', animation: 'slide-in 0.28s ease', overflowY: 'auto' },
  sheetTitle: { fontSize: 28, fontWeight: 800 },
  sheetSub: { fontSize: 13, color: 'rgba(255,255,255,0.45)' },
  sheetHint: { marginTop: 'auto', fontSize: 13, color: 'rgba(255,255,255,0.35)' },
  empty: { marginTop: 16, color: 'rgba(255,255,255,0.45)' },
  board: { listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4, marginTop: 12 },
  row: { display: 'grid', gridTemplateColumns: '32px 60px minmax(0,1fr) auto', alignItems: 'center', gap: 12, padding: '8px 10px', borderRadius: 10, fontSize: 16 },
  rowMe: { background: 'rgba(251,191,36,0.1)', border: '1px solid rgba(251,191,36,0.35)' },
  rank: { fontFamily: mono, fontWeight: 900 },
  initials: { fontFamily: mono, fontWeight: 900, letterSpacing: 2 },
  place: { color: 'rgba(255,255,255,0.6)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  time: { fontFamily: mono, fontVariantNumeric: 'tabular-nums' },
  full: { height: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, background: '#080810', color: '#fff', textAlign: 'center', padding: 24 },
  fullTitle: { fontSize: 26, fontWeight: 800 },
  fullSub: { color: 'rgba(255,255,255,0.5)' },
  fullBtn: { marginTop: 12, padding: '12px 28px', fontSize: 15, fontWeight: 700, color: '#fff', background: 'linear-gradient(135deg, #818cf8, #6366f1)', border: 'none', borderRadius: 12, cursor: 'pointer' },
}

'use client'
import { use, useEffect, useState } from 'react'
import { clockSynced, serverNow } from '@/lib/socket'
import { useRoom } from '@/lib/useRoom'
import { useNetStats } from '@/lib/useNetStats'
import type { RoomState, View } from '@/lib/room'

const TABS: [View, string][] = [['game', 'Play'], ['leaderboard', 'Leaderboard'], ['network', 'Network']]

/**
 * The phone. During a round it is the pump; the rest of the time it is the TV's remote:
 * the tab it shows is the view on the TV, and whatever the TV's mouse does shows up here.
 */
export default function ControllerScreen({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params)
  const roomId = sessionId.toUpperCase()
  const { state, status, error, send, retry } = useRoom('phone', roomId)
  const net = useNetStats(!!state?.tv)
  const [pressed, setPressed] = useState(false)

  function pump() {
    send({ type: 'pump', sentAt: clockSynced() ? serverNow() : undefined })
    setPressed(true)
    setTimeout(() => setPressed(false), 110)
    if (navigator.vibrate) navigator.vibrate(25)
  }

  const g = state?.game
  const inRound = g?.phase === 'countdown' || g?.phase === 'playing'
  const showTabs = !!state?.tv && status === 'ready' && !inRound

  return (
    <div style={s.root}>
      <div style={s.topBar}>
        <span style={s.logo}>PUMP.TV</span>
        <span style={s.ping}>
          <span style={{ ...s.dot, background: state?.tv ? '#4ade80' : '#ef4444', boxShadow: `0 0 6px ${state?.tv ? '#4ade80' : '#ef4444'}` }} />
          {net.own ? `${Math.round(net.own.mean)} ms` : '…'}
        </span>
        <span style={s.code}>{roomId}</span>
      </div>

      <div style={s.content}>
        {status === 'connecting' && <Message spinner title="Connecting…" />}
        {status === 'error' && <Message title={error} sub="Check the code on the TV." action={['RETRY', retry]} />}
        {status === 'closed' && <Message title="This room closed" sub="The TV was away for a while. Scan the QR on the TV again." />}
        {status === 'ready' && state && !state.tv && (
          <Message icon="📺" title="The TV isn't in the room" sub="Open PUMP.TV on the TV again: it comes back to this room on its own." />
        )}
        {status === 'ready' && state?.tv && <Body state={state} send={send} pump={pump} pressed={pressed} net={net} />}
      </div>

      {showTabs && state && (
        <nav style={s.tabs} aria-label="TV views">
          {TABS.map(([view, label]) => (
            <button key={view} style={{ ...s.tab, ...(state.view === view ? s.tabOn : {}) }}
              aria-pressed={state.view === view} onClick={() => send({ type: 'view', view })}>
              {label}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}

type Send = ReturnType<typeof useRoom>['send']
type Net = ReturnType<typeof useNetStats>

function Body({ state, send, pump, pressed, net }: { state: RoomState; send: Send; pump: () => void; pressed: boolean; net: Net }) {
  const g = state.game
  const [, tick] = useState(0)
  useEffect(() => {
    if (g.phase !== 'countdown') return
    const t = setInterval(() => tick(n => n + 1), 100)
    return () => clearInterval(t)
  }, [g.phase])

  if (g.phase === 'countdown') {
    const left = g.startsAt ? Math.max(1, Math.ceil((g.startsAt - serverNow()) / 1000)) : 3
    return <div style={s.count}>{left}</div>
  }

  if (g.phase === 'playing') {
    return (
      <div style={s.playArea}>
        <p style={s.pumpCount}>
          <span key={g.pumps} style={{ ...s.pumpNumber, animation: 'pump-flash 0.25s ease-out' }}>{g.pumps}</span>
          <span style={s.pumpLabel}>pumps</span>
        </p>
        <button
          style={{
            ...s.pumpBtn,
            transform: pressed ? 'scale(0.93)' : 'scale(1)',
            boxShadow: pressed ? '0 0 20px rgba(99,102,241,0.3)' : '0 0 60px rgba(99,102,241,0.5), 0 20px 60px rgba(0,0,0,0.5)',
            background: pressed ? 'linear-gradient(135deg, #4f46e5, #7c3aed)' : 'linear-gradient(135deg, #818cf8, #6366f1)',
          }}
          onPointerDown={e => { e.preventDefault(); pump() }}
          onContextMenu={e => e.preventDefault()}
        >
          PUMP
        </button>
        <p style={s.hint}>TAP FAST</p>
      </div>
    )
  }

  if (state.view === 'network') {
    return (
      <div style={s.center}>
        <button style={{ ...s.pumpBtn, width: 170, height: 170, fontSize: 26, transform: pressed ? 'scale(0.93)' : 'scale(1)' }}
          onPointerDown={e => { e.preventDefault(); pump() }} onContextMenu={e => e.preventDefault()}>
          TAP
        </button>
        <p style={s.sub}>Each tap travels to the server and back to the TV. Watch it on the map.</p>
        <div style={s.stats}>
          <span>your phone</span><strong>{net.own ? `${Math.round(net.own.mean)} ms` : '—'}</strong>
          <span>the TV</span><strong>{net.peer ? `${Math.round(net.peer.mean)} ms` : '—'}</strong>
        </div>
      </div>
    )
  }

  if (state.view === 'leaderboard') {
    return (
      <div style={s.center}>
        {g.saved ? (
          <>
            <p style={s.rankBig}>#{g.saved.rank}</p>
            <p style={s.sub}>{g.saved.name} · {((g.timeMs ?? 0) / 1000).toFixed(2)} s</p>
          </>
        ) : (
          <p style={s.title}>Leaderboard</p>
        )}
        <p style={s.sub}>{state.board.length ? `Best: ${state.board[0].name} · ${(state.board[0].timeMs / 1000).toFixed(2)} s` : 'No one has inflated the balloon yet.'}</p>
        <button style={s.cta} onClick={() => send({ type: 'play' })}>PLAY</button>
      </div>
    )
  }

  if (g.phase === 'won') {
    return (
      <div style={s.center}>
        <p style={s.rankBig}>{((g.timeMs ?? 0) / 1000).toFixed(2)} s</p>
        <p style={s.sub}>{g.pumps} pumps</p>
        {g.saved ? <p style={s.sub}>Saved as {g.saved.name} · #{g.saved.rank}</p> : <Initials onSave={name => send({ type: 'save-name', name })} />}
        <button style={g.saved ? s.cta : s.ghost} onClick={() => send({ type: 'play' })}>AGAIN</button>
      </div>
    )
  }

  return (
    <div style={s.center}>
      <div style={s.pulsingDot} />
      <p style={s.title}>Connected to the TV</p>
      <button style={s.cta} onClick={() => send({ type: 'play' })}>PLAY</button>
    </div>
  )
}

function Initials({ onSave }: { onSave: (name: string) => void }) {
  const [name, setName] = useState('')
  return (
    <form style={s.initials} onSubmit={e => { e.preventDefault(); onSave(name) }}>
      <label htmlFor="initials" style={s.label}>YOUR INITIALS</label>
      <input
        id="initials" style={s.input} maxLength={3} value={name} placeholder="AAA" autoComplete="off"
        autoCapitalize="characters" spellCheck={false}
        onChange={e => setName(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
      />
      <button type="submit" style={s.cta}>SAVE</button>
    </form>
  )
}

function Message({ title, sub, icon, spinner, action }: { title: string; sub?: string; icon?: string; spinner?: boolean; action?: [string, () => void] }) {
  return (
    <div style={s.center}>
      {spinner && <div style={s.spinner} />}
      {icon && <p style={{ fontSize: 40 }}>{icon}</p>}
      <p style={s.title}>{title}</p>
      {sub && <p style={s.sub}>{sub}</p>}
      {action && <button style={s.ghost} onClick={action[1]}>{action[0]}</button>}
    </div>
  )
}

const mono = 'ui-monospace, Menlo, monospace'
const s: Record<string, React.CSSProperties> = {
  root: { display: 'flex', flexDirection: 'column', height: '100dvh', background: '#080810', color: '#fff', userSelect: 'none', WebkitUserSelect: 'none', touchAction: 'manipulation', overscrollBehavior: 'none' },
  topBar: { display: 'flex', alignItems: 'center', gap: 12, padding: '14px 20px', borderBottom: '1px solid rgba(255,255,255,0.06)', flexShrink: 0 },
  logo: { fontSize: 14, fontWeight: 800, letterSpacing: 3, color: '#818cf8' },
  ping: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontFamily: mono, color: 'rgba(255,255,255,0.5)' },
  dot: { width: 7, height: 7, borderRadius: '50%' },
  code: { fontSize: 12, fontWeight: 700, letterSpacing: 3, color: 'rgba(255,255,255,0.3)', fontFamily: mono, background: 'rgba(255,255,255,0.04)', padding: '4px 10px', borderRadius: 6 },
  content: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 0 },
  center: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, padding: 28, textAlign: 'center', animation: 'fade-in 0.3s ease' },
  title: { fontSize: 22, fontWeight: 700, color: 'rgba(255,255,255,0.85)' },
  sub: { fontSize: 14, color: 'rgba(255,255,255,0.45)', maxWidth: 260, lineHeight: 1.5 },
  spinner: { width: 40, height: 40, border: '3px solid rgba(255,255,255,0.08)', borderTop: '3px solid #818cf8', borderRadius: '50%', animation: 'spin 0.8s linear infinite' },
  pulsingDot: { width: 16, height: 16, borderRadius: '50%', background: '#4ade80', boxShadow: '0 0 16px #4ade80', animation: 'pulse-glow 1.5s ease-in-out infinite' },
  cta: { padding: '18px 56px', fontSize: 24, fontWeight: 900, letterSpacing: 4, background: 'linear-gradient(135deg, #818cf8, #6366f1)', border: 'none', borderRadius: 16, color: '#fff', cursor: 'pointer', boxShadow: '0 0 40px rgba(99,102,241,0.45)', WebkitTapHighlightColor: 'transparent' },
  ghost: { padding: '12px 32px', fontSize: 15, fontWeight: 800, letterSpacing: 3, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 12, color: '#fff', cursor: 'pointer', WebkitTapHighlightColor: 'transparent' },
  count: { fontFamily: mono, fontWeight: 900, fontSize: 120, color: '#fbbf24', textShadow: '0 0 40px rgba(251,191,36,0.5)' },
  playArea: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 32, width: '100%' },
  pumpCount: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 },
  pumpNumber: { fontSize: 56, fontWeight: 900, color: '#818cf8', lineHeight: 1, fontVariantNumeric: 'tabular-nums', fontFamily: mono, display: 'inline-block' },
  pumpLabel: { fontSize: 12, color: 'rgba(255,255,255,0.3)', letterSpacing: 3, textTransform: 'uppercase' },
  pumpBtn: { width: 240, height: 240, borderRadius: '50%', border: 'none', fontSize: 36, fontWeight: 900, letterSpacing: 4, color: '#fff', cursor: 'pointer', background: 'linear-gradient(135deg, #818cf8, #6366f1)', boxShadow: '0 0 60px rgba(99,102,241,0.5)', transition: 'transform 80ms ease, box-shadow 80ms ease, background 80ms ease', WebkitTapHighlightColor: 'transparent' },
  hint: { fontSize: 11, letterSpacing: 4, color: 'rgba(255,255,255,0.2)' },
  rankBig: { fontFamily: mono, fontWeight: 900, fontSize: 52, color: '#fbbf24', lineHeight: 1 },
  stats: { display: 'grid', gridTemplateColumns: 'auto auto', gap: '6px 18px', fontSize: 13, color: 'rgba(255,255,255,0.5)', fontFamily: mono },
  initials: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 },
  label: { fontSize: 11, letterSpacing: 3, color: 'rgba(255,255,255,0.4)' },
  input: { width: 150, padding: '10px 0', fontSize: 36, fontWeight: 900, letterSpacing: 12, textAlign: 'center', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 10, color: '#fff', fontFamily: mono, outline: 'none' },
  tabs: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, padding: '10px 14px calc(12px + env(safe-area-inset-bottom))', borderTop: '1px solid rgba(255,255,255,0.06)', flexShrink: 0 },
  tab: { padding: '12px 0', fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.55)', background: 'rgba(255,255,255,0.05)', border: 'none', borderRadius: 10, cursor: 'pointer', WebkitTapHighlightColor: 'transparent' },
  tabOn: { background: 'rgba(129,140,248,0.24)', color: '#fff' },
}

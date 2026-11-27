'use client'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { WORLD_LAND_PATH } from './world-land'
import { buildRoute, WORLD_COPIES, type RouteNode } from './net/route'
import { fitView } from './net/RouteMap'
import { serverNow } from '@/lib/socket'
import { balloonAt, WIN, type RoomState } from '@/lib/room'
import type { useNetStats } from '@/lib/useNetStats'

type Net = ReturnType<typeof useNetStats>

const SVG_NS = 'http://www.w3.org/2000/svg'
// A tap's ball crosses the whole route at the measured latency, slowed down like the Network
// view so each pulse can be followed; the numbers on screen stay real.
const SLOWMO = 5
const COMET_MIN_MS = 700
const COMET_MAX_MS = 1600
const TRAIL = 5
const EARTH_KM = 40_075
// Balloon colors as it fills: indigo → violet → pink → gold.
const COLORS: [number, string, string][] = [[0, '#818cf8', '#4f46e5'], [0.4, '#c084fc', '#7c3aed'], [0.7, '#f472b6', '#db2777'], [0.9, '#fbbf24', '#f59e0b']]

const fmt = (n: number) => Math.round(n).toLocaleString('en-US')

interface Comet { dots: SVGCircleElement[]; label: SVGTextElement; start: number; dur: number; landed: boolean }
interface Ring { el: SVGCircleElement; x: number; y: number; start: number }
interface Bit { el: SVGRectElement; x: number; y: number; vx: number; vy: number; rot: number; vr: number; life: number }

/** Quadratic arcs through the nodes (bulging left of travel, like the Network view), mapped to pixels. */
function arcsPx(list: RouteNode[], toPx: (x: number, y: number) => { x: number; y: number }, move: boolean): string {
  if (list.length === 0) return ''
  const p0 = toPx(list[0].x, list[0].y)
  let d = move ? `M${p0.x} ${p0.y}` : ''
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i]
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1
    const bend = Math.min(0.22 * len, 25)
    const c = toPx((a.x + b.x) / 2 + (dy / len) * bend, (a.y + b.y) / 2 - (dx / len) * bend)
    const e = toPx(b.x, b.y)
    d += ` Q${c.x} ${c.y} ${e.x} ${e.y}`
  }
  return d
}

function labelFor(n: RouteNode): string {
  const phone = n.kinds.includes('phone'), tv = n.kinds.includes('tv')
  if (n.kinds.includes('server')) return `server · ${n.sub}`
  if (phone && tv) return `your room · ${n.sub}`
  if (phone) return `your phone · ${n.sub}`
  if (tv) return `this TV · ${n.sub}`
  return `${n.title.toLowerCase()} · ${n.sub}`
}

/**
 * The game screen: the balloon in front, the real route of every tap on a dim map behind it.
 * The map lights up each time a tap arrives; the balloon reads the room's game state and
 * decays locally with the server's clock between messages.
 */
export function GameScene({ state, net, onPlay }: { state: RoomState; net: Net; onPlay: () => void }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 1280, h: 720 })
  const [lastTap, setLastTap] = useState<number | null>(null)
  const [, setTick] = useState(0)

  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect
      if (width > 0 && height > 0) setSize({ w: width, h: height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const route = useMemo(() => buildRoute('play', net.hello, net.peer), [net.hello, net.peer])
  const { w, h } = size
  const knot = { x: w * 0.79, y: h * 0.9 }
  const maxR = Math.min(h * 0.31, w * 0.17)
  const minR = maxR * 0.2

  const geom = useMemo(() => {
    if (!route) return null
    const geo = route.mode === 'geo'
    const view = fitView(route.nodes, w, h, { left: w * 0.08, right: w * 0.42, top: h * 0.2, bottom: h * 0.24 }, geo)
    const k = view.w / w
    const toPx = (x: number, y: number) => ({ x: (x - view.x) / k, y: (y - view.y) / k })
    const tvNode = route.nodes.find(n => n.kinds.includes('tv')) ?? route.down[route.down.length - 1]
    const tv = toPx(tvNode.x, tvNode.y)
    const kx = w * 0.79, ky = h * 0.9
    const tether = ` Q${tv.x + (kx - tv.x) * 0.45} ${Math.max(tv.y, ky) + h * 0.05} ${kx} ${ky}`
    const up = route.up.length > 1 ? arcsPx(route.up, toPx, true) : ''
    const down = arcsPx(route.down, toPx, true)
    const start = route.up.length > 1 ? up : `M${toPx(route.down[0].x, route.down[0].y).x} ${toPx(route.down[0].x, route.down[0].y).y}`
    return {
      geo, up, down,
      tether: `M${tv.x} ${tv.y}` + tether,
      full: start + arcsPx(route.down, toPx, false) + tether,
      land: `matrix(${1 / k} 0 0 ${1 / k} ${-view.x / k} ${-view.y / k})`,
      nodes: route.nodes.map(n => ({ n, p: toPx(n.x, n.y) })),
      km: route.km ?? 0,
    }
  }, [route, w, h])

  // ─── Live values for the animation loop ────────────────────────────────────
  const live = useRef({ state, geom, knot, maxR, minR })
  live.current = { state, geom, knot, maxR, minR }
  const refs = {
    up: useRef<SVGPathElement>(null), down: useRef<SVGPathElement>(null), tether: useRef<SVGPathElement>(null),
    full: useRef<SVGPathElement>(null), fx: useRef<SVGGElement>(null),
    balloon: useRef<SVGCircleElement>(null), halo: useRef<SVGCircleElement>(null), shine: useRef<SVGEllipseElement>(null),
    knotEl: useRef<SVGPathElement>(null), floor: useRef<SVGEllipseElement>(null), target: useRef<SVGCircleElement>(null),
    stopA: useRef<SVGStopElement>(null), stopB: useRef<SVGStopElement>(null),
  }
  const anim = useRef({ heat: 0, bumpAt: -1e9, wonAt: 0, comets: [] as Comet[], rings: [] as Ring[], bits: [] as Bit[] })

  // A tap arrived: send a ball along its whole route, phone → server → TV → balloon, in slow
  // motion so each pulse can be followed. The balloon itself already reacts at the real
  // latency (it reads the room's state); the ball only shows the path the tap took.
  const lastSeq = useRef<number | null>(null)
  useEffect(() => {
    const tap = state.tap
    if (!tap) return
    if (lastSeq.current == null) { lastSeq.current = tap.seq; return }
    if (tap.seq <= lastSeq.current) return
    lastSeq.current = tap.seq
    let down = serverNow() - tap.serverAt
    if (!(down >= 0 && down < 5000)) down = net.own ? net.own.mean / 2 : 0
    const up = tap.up ?? (net.peer ? net.peer.mean / 2 : 0)
    setLastTap(up + down)
    const dur = Math.min(COMET_MAX_MS, Math.max(COMET_MIN_MS, (up + down) * SLOWMO))

    const a = anim.current
    a.heat = Math.min(1, a.heat + 0.25)
    const layer = refs.fx.current, full = refs.full.current, g = live.current.geom
    if (!layer || !full || !g || a.comets.length > 30) return
    const r = Math.max(5, h * 0.009)
    const dots = Array.from({ length: TRAIL }, (_, k) => {
      const c = document.createElementNS(SVG_NS, 'circle')
      c.setAttribute('fill', '#fbbf24')
      c.setAttribute('r', String(r * (1 - k * 0.18)))
      c.setAttribute('opacity', '0')
      if (k === 0) c.setAttribute('filter', 'url(#scene-pkt-glow)')
      return c
    })
    const label = document.createElementNS(SVG_NS, 'text')
    label.setAttribute('fill', '#fbbf24')
    label.setAttribute('font-family', 'monospace')
    label.setAttribute('font-weight', '700')
    label.setAttribute('font-size', String(Math.max(12, h * 0.022)))
    label.setAttribute('text-anchor', 'end')
    label.textContent = g.km ? `+${fmt(g.km)} km` : ''
    label.style.opacity = '0'
    layer.append(...dots.slice().reverse(), label)
    a.comets.push({ dots, label, start: performance.now(), dur, landed: false })
  }, [state.tap?.seq]) // eslint-disable-line react-hooks/exhaustive-deps

  // Each pump that counted bounces the balloon.
  const lastPumps = useRef(state.game.pumps)
  useEffect(() => {
    if (state.game.pumps > lastPumps.current) anim.current.bumpAt = performance.now()
    lastPumps.current = state.game.pumps
  }, [state.game.pumps])

  // A win: confetti from the top of the balloon.
  const lastPhase = useRef(state.game.phase)
  useEffect(() => {
    const was = lastPhase.current
    lastPhase.current = state.game.phase
    if (state.game.phase !== 'won' || was === 'won') return
    anim.current.wonAt = performance.now()
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const layer = refs.fx.current
    if (!layer) return
    const palette = ['#fbbf24', '#f472b6', '#818cf8', '#4ade80', '#fde68a']
    const cy = knot.y - maxR * 2
    for (let i = 0; i < 90; i++) {
      const ang = Math.random() * Math.PI * 2, v = h * (0.25 + Math.random() * 0.45)
      const el = document.createElementNS(SVG_NS, 'rect')
      el.setAttribute('width', String(h * 0.014)); el.setAttribute('height', String(h * 0.007))
      el.setAttribute('fill', palette[i % palette.length])
      layer.appendChild(el)
      anim.current.bits.push({ el, x: knot.x, y: cy, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v - h * 0.25, rot: Math.random() * 360, vr: (Math.random() - 0.5) * 720, life: 0 })
    }
  }, [state.game.phase]) // eslint-disable-line react-hooks/exhaustive-deps

  // Re-render a few times a second during the countdown and right after GO.
  useEffect(() => {
    const p = state.game.phase
    if (p !== 'countdown' && p !== 'playing') return
    const t = setInterval(() => setTick(n => n + 1), 100)
    return () => clearInterval(t)
  }, [state.game.phase])

  // ─── Animation loop ────────────────────────────────────────────────────────
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const { state: st, knot: kn, maxR: R, minR: r0 } = live.current
      const a = anim.current
      const g = st.game

      // Route: dim at rest, lit by traffic, cooling down on its own.
      a.heat = Math.max(0, a.heat - dt * 1.3)
      const on = st.phone
      for (const p of [refs.up.current, refs.down.current]) {
        if (!p) continue
        p.style.opacity = String(on ? 0.3 + 0.7 * a.heat : 0.18)
        p.setAttribute('stroke-width', String(1.4 + 1.6 * a.heat))
      }
      if (refs.tether.current) refs.tether.current.style.opacity = String(on ? 0.45 + 0.55 * a.heat : 0.2)

      // Tap balls: a head and a fading trail riding the route, a ring where they reach the balloon.
      const full = refs.full.current
      const L = full ? full.getTotalLength() : 0
      a.comets = a.comets.filter(c => {
        const t = (now - c.start) / c.dur
        if (!full || t >= 1.6) { c.dots.forEach(d => d.remove()); c.label.remove(); return false }
        const spacing = Math.max(10, L * 0.03)
        c.dots.forEach((dot, k) => {
          const at = t * L - k * spacing
          if (at < 0 || at > L) { dot.setAttribute('opacity', '0'); return }
          const pt = full.getPointAtLength(at)
          dot.setAttribute('cx', String(pt.x))
          dot.setAttribute('cy', String(pt.y))
          dot.setAttribute('opacity', String(1 - k * 0.2))
        })
        if (t >= 1 && !c.landed) {
          c.landed = true
          const end = full.getPointAtLength(L)
          const ring = document.createElementNS(SVG_NS, 'circle')
          ring.setAttribute('fill', 'none')
          ring.setAttribute('stroke', '#fbbf24')
          refs.fx.current?.appendChild(ring)
          a.rings.push({ el: ring, x: end.x, y: end.y, start: now })
        }
        // "+N km" floats up beside the balloon once the ball lands.
        const f = Math.max(0, (t - 1) / 0.6)
        c.label.setAttribute('x', String(kn.x - R * 0.9))
        c.label.setAttribute('y', String(kn.y - R * 0.6 - f * R * 0.5))
        c.label.style.opacity = String(t < 1 ? 0 : 1 - f)
        return true
      })
      a.rings = a.rings.filter(rg => {
        const f = (now - rg.start) / 650
        if (f >= 1) { rg.el.remove(); return false }
        rg.el.setAttribute('cx', String(rg.x)); rg.el.setAttribute('cy', String(rg.y))
        rg.el.setAttribute('r', String(6 + f * 28))
        rg.el.setAttribute('stroke-width', '2')
        rg.el.setAttribute('opacity', String(1 - f))
        return true
      })

      // Balloon: grows, bounces on arrival, trembles near the goal, floats up on a win.
      const won = g.phase === 'won'
      const fill = won ? 1 : balloonAt(g, serverNow()) / WIN
      const bump = still ? 1 : 1 + 0.09 * Math.exp(-(now - a.bumpAt) / 110)
      const radius = won ? R : (r0 + fill * (R - r0)) * bump
      const shake = !still && !won && fill > 0.85 ? Math.sin(now / 22) * R * 0.02 * (fill - 0.85) / 0.15 : 0
      const lift = won && !still ? -Math.min(1, (now - a.wonAt) / 900) * R * 0.25 + Math.sin(now / 600) * R * 0.04 : 0
      const cx = kn.x + shake, cy = kn.y - R * 0.04 - radius + lift
      const color = COLORS.reduce((c, k) => (fill >= k[0] ? k : c), COLORS[0])
      refs.stopA.current?.setAttribute('stop-color', color[1])
      refs.stopB.current?.setAttribute('stop-color', color[2])
      const b = refs.balloon.current, hl = refs.halo.current, sh = refs.shine.current
      if (b) { b.setAttribute('cx', String(cx)); b.setAttribute('cy', String(cy)); b.setAttribute('r', String(radius)) }
      if (hl) {
        hl.setAttribute('cx', String(cx)); hl.setAttribute('cy', String(cy)); hl.setAttribute('r', String(radius * 1.12))
        hl.setAttribute('fill', color[2]); hl.setAttribute('opacity', String(0.15 + 0.45 * fill))
      }
      if (sh) {
        sh.setAttribute('cx', String(cx - radius * 0.32)); sh.setAttribute('cy', String(cy - radius * 0.38))
        sh.setAttribute('rx', String(radius * 0.26)); sh.setAttribute('ry', String(radius * 0.18))
      }
      refs.knotEl.current?.setAttribute('transform', `translate(${shake},${lift})`)
      refs.floor.current?.setAttribute('rx', String(R * 0.1 + radius * 0.35))
      const t = refs.target.current
      if (t) {
        t.style.opacity = g.phase === 'playing' ? '1' : '0'
        t.setAttribute('stroke', fill > 0.85 && !won ? `rgba(251,191,36,${0.45 + 0.35 * Math.sin(now / 90)})` : 'rgba(255,255,255,0.14)')
      }

      // Confetti
      a.bits = a.bits.filter(c => {
        c.life += dt; c.vy += live.current.maxR * 2.6 * dt; c.vx *= 0.985
        c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt
        c.el.setAttribute('transform', `translate(${c.x},${c.y}) rotate(${c.rot})`)
        c.el.setAttribute('opacity', String(Math.max(0, 1 - c.life / 2.4)))
        if (c.life > 2.4) { c.el.remove(); return false }
        return true
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Text ──────────────────────────────────────────────────────────────────
  const g = state.game
  const now = serverNow()
  const secsLeft = g.phase === 'countdown' && g.startsAt ? Math.ceil((g.startsAt - now) / 1000) : null
  const showGo = g.phase === 'playing' && g.startsAt != null && now - g.startsAt < 600
  const serverCity = net.hello && net.hello.server.region !== 'local' ? net.hello.server.label.split(',')[0] : null
  const km = geom?.km ?? 0
  const totalKm = km * g.pumps

  return (
    <div ref={wrapRef} style={s.wrap}>
      <svg width={w} height={h} style={{ position: 'absolute', inset: 0 }} aria-hidden="true">
        <defs>
          <radialGradient id="scene-balloon" cx="35%" cy="32%" r="75%">
            <stop ref={refs.stopA} offset="0%" stopColor="#818cf8" />
            <stop ref={refs.stopB} offset="100%" stopColor="#4f46e5" />
          </radialGradient>
          <radialGradient id="scene-spot" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="scene-fade" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0.5" stopColor="#080810" stopOpacity="0" />
            <stop offset="0.82" stopColor="#080810" stopOpacity="0.8" />
          </linearGradient>
          <filter id="scene-pkt-glow" x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <filter id="scene-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation={h * 0.02} /></filter>
        </defs>

        {/* Backdrop: a dim map, faded toward the balloon's side */}
        {geom?.geo && (
          <g transform={geom.land}>
            {WORLD_COPIES.map(dx => (
              <path key={dx} transform={`translate(${dx} 0)`} d={WORLD_LAND_PATH} fill="rgba(129,140,248,0.06)" stroke="rgba(129,140,248,0.18)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
          </g>
        )}
        <rect x={0} y={0} width={w} height={h} fill="url(#scene-fade)" />

        {/* The route of every tap */}
        {geom && (
          <>
            <path ref={refs.up} d={geom.up} fill="none" stroke="#818cf8" strokeDasharray="3 6" strokeLinecap="round" />
            <path ref={refs.down} d={geom.down} fill="none" stroke="#f472b6" strokeDasharray="3 6" strokeLinecap="round" />
            <path ref={refs.tether} d={geom.tether} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={1.4} strokeLinecap="round" />
            <path ref={refs.full} d={geom.full} fill="none" stroke="none" />
            {geom.nodes.map(({ n, p }) => {
              const home = n.kinds.includes('phone') || n.kinds.includes('tv')
              const color = n.kinds.includes('server') ? '#f472b6' : home ? '#4ade80' : 'rgba(251,191,36,0.85)'
              // Home labels sit below-left, away from the tether, unless that would leave the screen.
              const left = home && p.x > w * 0.25
              return (
                <g key={n.key}>
                  <circle cx={p.x} cy={p.y} r={home ? 6 : 5} fill="#0b0b16" stroke={color} strokeWidth={2} />
                  <text x={p.x + (left ? -12 : 12)} y={p.y + (home ? 20 : 4)} textAnchor={left ? 'end' : 'start'}
                    fontSize={Math.max(11, h * 0.019)} fill="rgba(236,235,245,0.62)"
                    style={{ paintOrder: 'stroke' }} stroke="#080810" strokeWidth={3}>
                    {labelFor(n)}
                  </text>
                </g>
              )
            })}
          </>
        )}

        {/* The stage: the balloon is a foreground object, not a place on the map */}
        <circle cx={knot.x} cy={knot.y - maxR} r={maxR * 1.5} fill="url(#scene-spot)" />
        <ellipse ref={refs.floor} cx={knot.x} cy={knot.y + h * 0.012} rx={maxR * 0.3} ry={h * 0.012} fill="rgba(0,0,0,0.6)" filter="url(#scene-soft)" />
        <circle ref={refs.target} cx={knot.x} cy={knot.y - maxR * 1.04} r={maxR} fill="none" strokeWidth={1.2} strokeDasharray="4 6" style={{ opacity: 0 }} />
        <g style={{ opacity: state.phone ? 1 : 0.4, transition: 'opacity 300ms' }}>
          <circle ref={refs.halo} cx={knot.x} cy={knot.y - minR} r={minR} filter="url(#scene-soft)" />
          <circle ref={refs.balloon} cx={knot.x} cy={knot.y - minR} r={minR} fill="url(#scene-balloon)" />
          <ellipse ref={refs.shine} fill="rgba(255,255,255,0.3)" />
          <path ref={refs.knotEl} d={`M${knot.x - h * 0.011} ${knot.y + h * 0.006} L${knot.x + h * 0.011} ${knot.y + h * 0.006} L${knot.x} ${knot.y - h * 0.006} z`} fill="rgba(255,255,255,0.75)" />
        </g>
        <g ref={refs.fx} />
      </svg>

      {/* Last tap: the one number that matters */}
      {state.phone && (
        <div style={s.hud}>
          <div style={s.kicker}>YOUR LAST TAP</div>
          <div style={s.big}>{lastTap != null ? Math.round(lastTap) : '—'}<span style={s.unit}> ms</span></div>
          <div style={s.sub}>
            {lastTap == null ? 'tap PUMP and watch the air travel'
              : serverCity ? `went to ${serverCity} and back to inflate this balloon` : 'went to the server and back'}
          </div>
          {lastTap != null && km > 0 && <div style={s.km}>{fmt(km)} km in {Math.round(lastTap)} ms</div>}
        </div>
      )}

      {(g.phase === 'playing' || g.phase === 'won') && (
        <div style={s.pumps}>
          <span key={g.pumps} style={{ ...s.pumpsN, animation: 'pump-flash 0.25s ease-out' }}>{g.pumps}</span>
          <span style={s.kicker}>PUMPS</span>
        </div>
      )}

      {/* 3 · 2 · 1 · GO over the balloon, on both screens at the same server time */}
      {(secsLeft != null || showGo) && (
        <div style={{ ...s.count, left: knot.x, top: knot.y - maxR * 1.05 }}>
          <span key={secsLeft ?? 'go'} style={{ animation: 'pump-flash 0.3s ease-out', display: 'inline-block' }}>
            {secsLeft != null ? Math.max(1, secsLeft) : 'GO!'}
          </span>
        </div>
      )}

      {state.phone && g.phase === 'lobby' && (
        <div style={s.center}>
          <div style={s.title}>Ready</div>
          <div style={s.line}>Press PLAY on your phone</div>
          <button style={s.play} onClick={onPlay}>or click here</button>
        </div>
      )}

      {g.phase === 'won' && (
        <div style={s.center}>
          <div style={{ ...s.title, color: '#fbbf24', textShadow: '0 0 40px rgba(251,191,36,0.5)' }}>PERFECT INFLATION!</div>
          <div style={s.line}>{((g.timeMs ?? 0) / 1000).toFixed(2)} s · {g.pumps} pumps</div>
          {km > 0 && <div style={{ ...s.line, color: '#f472b6' }}>your air traveled {fmt(totalKm)} km</div>}
          {km > 0 && <div style={s.small}>≈ {Math.max(1, Math.round(totalKm / EARTH_KM))} trips around the world</div>}
          <div style={{ ...s.small, marginTop: 10 }}>
            {g.saved ? `Saved as ${g.saved.name} · #${g.saved.rank}` : 'Enter your initials on your phone'}
          </div>
        </div>
      )}
    </div>
  )
}

const mono = 'ui-monospace, Menlo, monospace'
const s: Record<string, React.CSSProperties> = {
  wrap: { position: 'absolute', inset: 0, overflow: 'hidden' },
  hud: { position: 'absolute', left: '4%', bottom: '6%', pointerEvents: 'none', textShadow: '0 1px 8px #000' },
  kicker: { fontFamily: mono, fontSize: 'clamp(10px, 1.1vw, 14px)', letterSpacing: 4, color: 'rgba(236,235,245,0.5)' },
  big: { fontFamily: mono, fontWeight: 800, fontSize: 'clamp(40px, 6.5vw, 96px)', lineHeight: 1, color: '#fbbf24', fontVariantNumeric: 'tabular-nums', textShadow: '0 0 30px rgba(251,191,36,0.4)' },
  unit: { fontSize: '0.4em', color: 'rgba(251,191,36,0.7)' },
  sub: { fontSize: 'clamp(12px, 1.3vw, 18px)', color: 'rgba(236,235,245,0.65)', marginTop: 6 },
  km: { fontSize: 'clamp(12px, 1.3vw, 18px)', color: '#f472b6', marginTop: 2 },
  pumps: { position: 'absolute', right: '3%', top: '13%', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', pointerEvents: 'none' },
  pumpsN: { fontFamily: mono, fontWeight: 800, fontSize: 'clamp(32px, 4.5vw, 64px)', lineHeight: 1, color: '#fff', textShadow: '0 0 24px rgba(129,140,248,0.8)' },
  count: { position: 'absolute', transform: 'translate(-50%, -50%)', fontFamily: mono, fontWeight: 900, fontSize: 'clamp(80px, 14vw, 200px)', color: '#fbbf24', textShadow: '0 0 60px rgba(251,191,36,0.6)', pointerEvents: 'none' },
  center: { position: 'absolute', left: '30%', top: '46%', transform: 'translate(-50%, -50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textAlign: 'center', textShadow: '0 2px 12px #000', animation: 'fade-in 0.4s ease' },
  title: { fontSize: 'clamp(28px, 4vw, 56px)', fontWeight: 900, letterSpacing: 2, color: '#ecebf5' },
  line: { fontSize: 'clamp(14px, 1.6vw, 22px)', color: 'rgba(236,235,245,0.8)' },
  small: { fontSize: 'clamp(12px, 1.2vw, 16px)', color: 'rgba(236,235,245,0.55)' },
  play: { marginTop: 10, padding: '8px 18px', fontSize: 13, fontWeight: 700, letterSpacing: 1, color: '#c7cbff', background: 'rgba(129,140,248,0.12)', border: '1px solid rgba(129,140,248,0.4)', borderRadius: 10, cursor: 'pointer' },
}

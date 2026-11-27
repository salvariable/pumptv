'use client'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { WORLD_LAND_PATH } from '../world-land'
import { arcPath, WORLD_COPIES, type Route, type RouteNode } from './route'

// Animation is slowed down so a ~100 ms hop is visible; the numbers on screen stay real.
export const SLOWMO = 5
export const MIN_LEG_MS = 450
const SVG_NS = 'http://www.w3.org/2000/svg'

export const COLORS = { up: '#818cf8', down: '#f472b6', pump: '#fbbf24', ping: '#67e8f9', node: '#ffffff' }

export interface Timings {
  /** One-way ms phone → server (½ RTT of the phone), null if unknown. */
  up: number | null
  /** One-way ms server → TV (½ RTT of the TV). */
  down: number | null
}

interface Props {
  route: Route
  pad: Pad
  pumps: number
  pingSeq: number
  pingFrom: 'phone' | 'tv'
  timings: Timings
}

interface Leg { path: SVGPathElement; dir: 1 | -1; dur: number }
interface Packet { legs: Leg[]; start: number; color: string; size: number; dots: SVGCircleElement[] }
interface Burst { el: SVGCircleElement; start: number; size: number }

export interface Pad { top: number; right: number; bottom: number; left: number }

/** Fit the nodes inside the box minus pixel padding (room for overlays and labels). */
export function fitView(nodes: RouteNode[], W: number, H: number, pad: Pad, geo: boolean) {
  const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y)
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
  const minSpan = geo ? 24 : 120
  const spanX = Math.max(minSpan, maxX - minX), spanY = Math.max(minSpan * 0.5, maxY - minY)
  const availW = Math.max(80, W - pad.left - pad.right), availH = Math.max(80, H - pad.top - pad.bottom)
  const k = Math.max(spanX / availW, spanY / availH) // view units per pixel
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2
  const x = cx - (pad.left + availW / 2) * k
  const y = cy - (pad.top + availH / 2) * k
  return { x, y, w: W * k, h: H * k }
}

export function RouteMap({ route, pad, pumps, pingSeq, pingFrom, timings }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const upRef = useRef<SVGPathElement>(null)
  const downRef = useRef<SVGPathElement>(null)
  const layerRef = useRef<SVGGElement>(null)
  const packets = useRef<Packet[]>([])
  const bursts = useRef<Burst[]>([])
  const [size, setSize] = useState({ w: 800, h: 450 })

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

  const geo = route.mode === 'geo'
  const view = useMemo(() => fitView(route.nodes, size.w, size.h, pad, geo), [route.nodes, size, pad, geo])
  const px = view.w / size.w // view units per screen pixel
  const upD = arcPath(route.up)
  const downD = arcPath(route.down)

  // Keep the latest values for the animation loop without restarting it.
  const live = useRef({ px, timings })
  live.current = { px, timings }

  // ─── Animation loop: marching dashes, packets, arrival bursts ────────────────
  useEffect(() => {
    let raf = 0
    const tick = (now: number) => {
      const { px } = live.current
      const offset = -(now / 1000) * 28 * px
      for (const p of [upRef.current, downRef.current]) if (p) p.style.strokeDashoffset = String(offset)

      packets.current = packets.current.filter(pk => {
        let t = now - pk.start
        let i = 0
        while (i < pk.legs.length && t > pk.legs[i].dur) { t -= pk.legs[i].dur; i++ }
        if (i >= pk.legs.length) {
          const last = pk.legs[pk.legs.length - 1]
          const end = last.path.getPointAtLength(last.dir === 1 ? last.path.getTotalLength() : 0)
          spawnBurst(end.x, end.y, pk.color, pk.size)
          pk.dots.forEach(d => d.remove())
          return false
        }
        const leg = pk.legs[i]
        const len = leg.path.getTotalLength()
        pk.dots.forEach((dot, k) => {
          const f = Math.max(0, Math.min(1, t / leg.dur - k * 0.035))
          const at = leg.path.getPointAtLength((leg.dir === 1 ? f : 1 - f) * len)
          dot.setAttribute('cx', String(at.x))
          dot.setAttribute('cy', String(at.y))
          dot.setAttribute('r', String((pk.size * (1 - k * 0.18)) * px))
        })
        return true
      })

      bursts.current = bursts.current.filter(b => {
        const f = (now - b.start) / 650
        if (f >= 1) { b.el.remove(); return false }
        b.el.setAttribute('r', String((b.size + f * b.size * 4) * px))
        b.el.setAttribute('opacity', String(1 - f))
        b.el.setAttribute('stroke-width', String(2 * px))
        return true
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  function spawnBurst(x: number, y: number, color: string, size: number) {
    const layer = layerRef.current
    if (!layer) return
    const el = document.createElementNS(SVG_NS, 'circle')
    el.setAttribute('cx', String(x)); el.setAttribute('cy', String(y))
    el.setAttribute('fill', 'none'); el.setAttribute('stroke', color)
    layer.appendChild(el)
    bursts.current.push({ el, start: performance.now(), size })
  }

  function spawnPacket(legs: Leg[], color: string, size: number) {
    const layer = layerRef.current
    if (!layer || legs.length === 0 || packets.current.length > 40) return
    const dots = [0, 1, 2, 3, 4].map(k => {
      const c = document.createElementNS(SVG_NS, 'circle')
      c.setAttribute('fill', color)
      c.setAttribute('opacity', String(1 - k * 0.2))
      if (k === 0) c.setAttribute('filter', 'url(#pkt-glow)')
      layer.appendChild(c)
      return c
    })
    packets.current.push({ legs, start: performance.now(), color, size, dots })
  }

  const legMs = (oneWay: number | null) => Math.max(MIN_LEG_MS, (oneWay ?? 100) * SLOWMO)

  // A PUMP: phone → server → TV.
  const lastPumps = useRef(pumps)
  useEffect(() => {
    if (pumps > lastPumps.current) {
      const legs: Leg[] = []
      if (upRef.current && upD) legs.push({ path: upRef.current, dir: 1, dur: legMs(timings.up) })
      if (downRef.current && downD) legs.push({ path: downRef.current, dir: 1, dur: legMs(timings.down) })
      spawnPacket(legs, COLORS.pump, 6)
    }
    lastPumps.current = pumps
  }, [pumps]) // eslint-disable-line react-hooks/exhaustive-deps

  // A ping: this screen → server → back.
  useEffect(() => {
    if (pingSeq === 0) return
    const fromPhone = pingFrom === 'phone'
    const path = fromPhone ? upRef.current : downRef.current
    if (!path || !(fromPhone ? upD : downD)) return
    const oneWay = fromPhone ? timings.up : timings.down
    const out: 1 | -1 = fromPhone ? 1 : -1
    spawnPacket([
      { path, dir: out, dur: legMs(oneWay) },
      { path, dir: (out * -1) as 1 | -1, dur: legMs(oneWay) },
    ], COLORS.ping, 3.5)
  }, [pingSeq]) // eslint-disable-line react-hooks/exhaustive-deps

  const dash = `${7 * px} ${9 * px}`

  // Label placement: try right, left, then below/above, skipping spots that collide with
  // another label or node. Works in screen pixels so it holds at any zoom.
  const labels = useMemo(() => {
    const boxes: { x0: number; y0: number; x1: number; y1: number }[] = []
    const toPx = (n: RouteNode) => ({ x: (n.x - view.x) / px, y: (n.y - view.y) / px })
    for (const n of route.nodes) { const p = toPx(n); boxes.push({ x0: p.x - 12, y0: p.y - 12, x1: p.x + 12, y1: p.y + 12 }) }
    // Keep labels out of the overlay bands (headline on top, chips at the bottom).
    boxes.push({ x0: 0, y0: -999, x1: size.w, y1: pad.top - 12 })
    boxes.push({ x0: 0, y0: size.h - pad.bottom + 12, x1: size.w, y1: size.h + 999 })
    const hit = (b: typeof boxes[number]) => boxes.some(o => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)
    return route.nodes.map(n => {
      const p = toPx(n)
      const w = Math.max(n.title.length * 8.5, n.sub.length * 6.6) + 6, h = 32
      const options = [
        { dx: 14, dy: -2, anchor: 'start' }, { dx: -14, dy: -2, anchor: 'end' },
        { dx: 14, dy: 30, anchor: 'start' }, { dx: -14, dy: 30, anchor: 'end' },
        { dx: 14, dy: -32, anchor: 'start' }, { dx: -14, dy: -32, anchor: 'end' },
      ] as const
      const fits = (o: typeof options[number]) => {
        const x0 = o.anchor === 'start' ? p.x + o.dx : p.x + o.dx - w
        return { x0, y0: p.y + o.dy - 16, x1: x0 + w, y1: p.y + o.dy + h - 16 }
      }
      const inView = (b: ReturnType<typeof fits>) => b.x0 > 4 && b.x1 < size.w - 4
      const pick = options.find(o => { const b = fits(o); return inView(b) && !hit(b) })
        ?? options.find(o => inView(fits(o))) ?? options[0]
      boxes.push(fits(pick))
      return { key: n.key, dx: pick.dx * px, dy: pick.dy * px, anchor: pick.anchor }
    })
  }, [route.nodes, view, px, size.w, size.h, pad])

  return (
    <div ref={wrapRef} style={{ position: 'absolute', inset: 0 }}>
      <svg
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        width={size.w}
        height={size.h}
        style={{ display: 'block' }}
        role="img"
        aria-label={`Route: ${route.nodes.map(n => `${n.title} (${n.sub})`).join(' → ')}`}
      >
        <defs>
          <filter id="pkt-glow" x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation={3 * px} result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <radialGradient id="map-vignette" cx="50%" cy="50%" r="70%">
            <stop offset="60%" stopColor="#080810" stopOpacity="0" />
            <stop offset="100%" stopColor="#080810" stopOpacity="0.85" />
          </radialGradient>
        </defs>

        {geo ? (
          <>
            {[-60, -30, 0, 30, 60].map(lat => (
              <line key={lat} x1={-360} x2={720} y1={90 - lat} y2={90 - lat}
                stroke="rgba(129,140,248,0.08)" strokeWidth={1 * px} strokeDasharray={lat === 0 ? `${4 * px} ${4 * px}` : undefined} />
            ))}
            {[-480, -420, -360, -300, -240, -180, -120, -60, 0, 60, 120, 180, 240, 300].map(lon => (
              <line key={lon} y1={-90} y2={270} x1={lon + 180} x2={lon + 180} stroke="rgba(129,140,248,0.05)" strokeWidth={1 * px} />
            ))}
            {WORLD_COPIES.map(dx => (
              <path key={dx} transform={`translate(${dx} 0)`} d={WORLD_LAND_PATH} fill="rgba(129,140,248,0.10)" stroke="rgba(165,180,252,0.28)" strokeWidth={0.8 * px} />
            ))}
          </>
        ) : (
          <text x={view.x + view.w / 2} y={view.y + view.h - 24 * px} textAnchor="middle" fontSize={11 * px} fill="rgba(255,255,255,0.25)" letterSpacing={3 * px}>
            LOCAL MODE · NO REAL LOCATIONS
          </text>
        )}
        <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="url(#map-vignette)" />

        {/* Route: soft glow underneath, marching dashes on top */}
        <path d={upD} fill="none" stroke={COLORS.up} strokeOpacity={0.25} strokeWidth={8 * px} strokeLinecap="round" />
        <path d={downD} fill="none" stroke={COLORS.down} strokeOpacity={0.22} strokeWidth={8 * px} strokeLinecap="round" />
        <path ref={upRef} d={upD} fill="none" stroke={COLORS.up} strokeWidth={2.4 * px} strokeDasharray={dash} strokeLinecap="round" />
        <path ref={downRef} d={downD} fill="none" stroke={COLORS.down} strokeWidth={2.4 * px} strokeDasharray={dash} strokeLinecap="round" />

        {/* Nodes */}
        {route.nodes.map(n => {
          const server = n.kinds.includes('server')
          const edgeOnly = n.kinds.every(k => k === 'edge')
          const color = server ? COLORS.down : edgeOnly ? '#fbbf24' : '#4ade80'
          const r = (server ? 9 : edgeOnly ? 6 : 8) * px
          const lb = labels.find(l => l.key === n.key)!
          return (
            <g key={n.key}>
              <circle cx={n.x} cy={n.y} r={r * 2.4} fill={color} opacity={0.12}>
                <animate attributeName="r" values={`${r * 1.6};${r * 3};${r * 1.6}`} dur="2.4s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.22;0.04;0.22" dur="2.4s" repeatCount="indefinite" />
              </circle>
              <circle cx={n.x} cy={n.y} r={r} fill="#080810" stroke={color} strokeWidth={2.5 * px} />
              <circle cx={n.x} cy={n.y} r={r * 0.45} fill={color} />
              <g style={{ paintOrder: 'stroke' }} stroke="#080810" strokeWidth={4 * px} strokeLinejoin="round">
                <text x={n.x + lb.dx} y={n.y + lb.dy} textAnchor={lb.anchor}
                  fontSize={14 * px} fontWeight={700} fill="#fff">{n.title}</text>
                <text x={n.x + lb.dx} y={n.y + lb.dy + 16 * px} textAnchor={lb.anchor}
                  fontSize={11.5 * px} fill="rgba(255,255,255,0.6)">{n.sub}</text>
              </g>
            </g>
          )
        })}

        <g ref={layerRef} />
      </svg>
    </div>
  )
}

'use client'
import { WORLD_LAND_PATH } from './world-land'

export interface MapPoint {
  key: string
  label: string
  lat: number
  lon: number
  color: string
}

// Equirectangular: x = lon + 180, y = 90 - lat. The view fits the points with padding
// and keeps a 360:136 aspect so the land outline is never stretched.
const ASPECT = 360 / 136
const FULL = { x: 0, y: 14, w: 360, h: 136 }

function fitView(points: MapPoint[]) {
  if (points.length === 0) return FULL
  const xs = points.map(p => p.lon + 180)
  const ys = points.map(p => 90 - p.lat)
  let w = Math.max(70, (Math.max(...xs) - Math.min(...xs)) * 1.6)
  let h = Math.max(w / ASPECT, (Math.max(...ys) - Math.min(...ys)) * 1.8)
  w = Math.min(360, Math.max(w, h * ASPECT))
  h = w / ASPECT
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2
  return {
    x: Math.min(360 - w, Math.max(0, cx - w / 2)),
    y: Math.min(180 - h, Math.max(0, cy - h / 2)),
    w, h,
  }
}

export function WorldMap({ points, height = 150 }: { points: MapPoint[]; height?: number }) {
  const v = fitView(points)
  const s = v.w / 360 // scale factor so dots and text keep a constant on-screen size
  const xy = (p: MapPoint) => [p.lon + 180, 90 - p.lat] as const

  return (
    <svg
      viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`}
      width="100%"
      height={height}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`Mapa: ${points.map(p => p.label).join(' → ') || 'sin ubicaciones'}`}
      style={{ display: 'block', background: 'rgba(129,140,248,0.04)', borderRadius: 10 }}
    >
      <path d={WORLD_LAND_PATH} fill="rgba(255,255,255,0.09)" stroke="rgba(255,255,255,0.14)" strokeWidth={0.4 * s} />
      {points.slice(1).map((p, i) => {
        const [x1, y1] = xy(points[i])
        const [x2, y2] = xy(p)
        const mx = (x1 + x2) / 2
        const my = (y1 + y2) / 2 - Math.hypot(x2 - x1, y2 - y1) * 0.25
        return (
          <path
            key={`${points[i].key}-${p.key}`}
            d={`M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}`}
            fill="none"
            stroke="#818cf8"
            strokeWidth={1.2 * s}
            strokeDasharray={`${3 * s} ${2 * s}`}
            opacity={0.8}
          />
        )
      })}
      {points.map((p, i) => {
        const [x, y] = xy(p)
        return (
          <g key={p.key}>
            <circle cx={x} cy={y} r={4.5 * s} fill={p.color} opacity={0.25} />
            <circle cx={x} cy={y} r={2.2 * s} fill={p.color} />
            <text
              x={x + 5 * s}
              y={y + (i % 2 === 0 ? -4 : 9) * s}
              fontSize={7.5 * s}
              fill="rgba(255,255,255,0.75)"
              style={{ fontFamily: 'inherit' }}
            >
              {p.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

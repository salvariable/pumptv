// In-memory registry of the screens that are in a session right now, plus the last
// visits, for /dashboard. Resets on every deploy, like the rest of the server state.

import type { DashboardSnapshot, LiveScreen, NetHello, RecentVisit, RttStats } from '../src/lib/net-types'

const RECENT_MAX = 30

const live = new Map<string, LiveScreen>() // socket.id → screen
const recent: RecentVisit[] = []
const totals = { games: 0, screens: 0, since: Date.now() }

const randomKey = () => Math.random().toString(36).slice(2, 10)

export function newPairKey() {
  return randomKey()
}

export function register(socketId: string, role: LiveScreen['role'], pair: string, hello: NetHello) {
  if (live.has(socketId)) return
  totals.screens++
  live.set(socketId, {
    key: randomKey(),
    pair,
    role,
    place: hello.self.geo,
    edge: hello.edge.id,
    rtt: null,
    since: Date.now(),
    pumps: 0,
    games: 0,
  })
}

export function updateRtt(socketId: string, rtt: RttStats) {
  const s = live.get(socketId)
  if (s) s.rtt = rtt
}

export function countPump(socketId: string) {
  const s = live.get(socketId)
  if (s) s.pumps++
}

export function countGame(socketIds: (string | null)[]) {
  totals.games++
  for (const id of socketIds) {
    const s = id ? live.get(id) : undefined
    if (s) s.games++
  }
}

export function unregister(socketId: string) {
  const s = live.get(socketId)
  if (!s) return
  live.delete(socketId)
  recent.unshift({
    role: s.role,
    place: s.place?.label ?? null,
    edge: s.edge,
    rttMean: s.rtt?.mean ?? null,
    durationMs: Date.now() - s.since,
    pumps: s.pumps,
    games: s.games,
    endedAt: Date.now(),
  })
  if (recent.length > RECENT_MAX) recent.pop()
}

export function snapshot(server: DashboardSnapshot['server']): DashboardSnapshot {
  return { live: [...live.values()], recent, totals, server }
}

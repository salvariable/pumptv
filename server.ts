import { createServer, IncomingMessage, ServerResponse } from 'http'
import { parse } from 'url'
import next from 'next'
import { Server } from 'socket.io'
import { buildHello, initNet, placeFor, serverPoint } from './net/server-net'
import * as live from './net/live'
import type { HumanScore, NetHello, PeerStats, RttStats } from './src/lib/net-types'

const dev = process.env.NODE_ENV !== 'production'
const hostname = '0.0.0.0'
const port = parseInt(process.env.PORT ?? '3000', 10)

const app = next({ dev, hostname, port })
const handle = app.getRequestHandler()

// ─── Session store ────────────────────────────────────────────────────────────

interface Session {
  playSocketId: string | null
  controllerSocketId: string | null
  status: 'waiting' | 'connected'
  pair: string // random key that groups the two screens on /dashboard
  // Per-tab ids sent by the clients, so a screen that reconnects with a new socket can take its seat back.
  playClient?: string
  controllerClient?: string
  dropTimer?: ReturnType<typeof setTimeout>
}

// How long a session survives without its TV before the phone is told the host left.
// Covers a TV tab reconnecting, a laptop waking up, or a server restart (deploy).
const PLAY_GRACE_MS = 30_000

const sessions = new Map<string, Session>()

function generateSessionId(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase()
}

// ─── Leaderboard store ───────────────────────────────────────────────────────

const scores: HumanScore[] = []

function addScore(score: HumanScore) {
  scores.push(score)
  scores.sort((a, b) => a.timeMs - b.timeMs)
  if (scores.length > 50) scores.pop()
}

// ─── HTTP API handlers ────────────────────────────────────────────────────────

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise(resolve => {
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => resolve(body))
  })
}

function handleApiSession(res: ServerResponse) {
  let sessionId = generateSessionId()
  while (sessions.has(sessionId)) sessionId = generateSessionId()
  sessions.set(sessionId, { playSocketId: null, controllerSocketId: null, status: 'waiting', pair: live.newPairKey() })
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ sessionId }))
}

function handleGetScores(res: ServerResponse) {
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(scores))
}

// Humans only: the TV posts after a win. The city comes from the request IP (GeoIP), never the IP itself.
async function handlePostScore(req: IncomingMessage, res: ServerResponse) {
  const body = await readBody(req)
  try {
    const raw = JSON.parse(body)
    const name = String(raw.name ?? '').toUpperCase().replace(/[^A-Z0-9?]/g, '').slice(0, 3) || '???'
    const pumps = Math.round(Number(raw.pumps))
    const timeMs = Math.round(Number(raw.timeMs))
    if (raw.type !== 'human' || !(pumps > 0 && pumps < 10_000) || !(timeMs > 500 && timeMs < 600_000)) throw new Error('bad score')
    addScore({ name, pumps, timeMs, place: placeFor(req.headers, req.socket.remoteAddress ?? ''), timestamp: Date.now() })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
  } catch {
    res.writeHead(400); res.end()
  }
}

// ─── App bootstrap ────────────────────────────────────────────────────────────

app.prepare().then(async () => {
  await initNet()

  const httpServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const { method, url } = req
    if (method === 'POST' && url === '/api/session')           { handleApiSession(res); return }
    if (method === 'GET'  && url === '/api/scores')            { handleGetScores(res); return }
    if (method === 'POST' && url === '/api/scores')            { await handlePostScore(req, res); return }
    handle(req, res, parse(url!, true))
  })

  const io = new Server(httpServer, { cors: { origin: '*' }, path: '/socket.io' })

  // Dashboard watchers get a fresh snapshot every 2 s while anyone is looking.
  setInterval(() => {
    if (io.sockets.adapter.rooms.get('dashboard')?.size) {
      io.to('dashboard').emit('dashboard:update', live.snapshot(serverPoint()))
    }
  }, 2000)

  io.on('connection', (socket) => {
    const hello = (): NetHello => buildHello(socket.handshake.headers, socket.handshake.address)
    const roleIn = (session: Session): PeerStats['role'] | null =>
      session.playSocketId === socket.id ? 'play' : session.controllerSocketId === socket.id ? 'controller' : null

    socket.on('dashboard:watch', () => {
      socket.join('dashboard')
      socket.emit('dashboard:update', live.snapshot(serverPoint()))
    })

    const alive = (id: string | null) => !!id && id !== socket.id && io.sockets.sockets.has(id)
    const clientOf = (data: unknown) => {
      const c = (data as { client?: unknown } | null)?.client
      return typeof c === 'string' ? c.slice(0, 40) : undefined
    }

    socket.on('create-session', (...args: unknown[]) => {
      const callback = args.find(a => typeof a === 'function') as ((data: { sessionId: string }) => void) | undefined
      if (!callback) return
      let sessionId = generateSessionId()
      while (sessions.has(sessionId)) sessionId = generateSessionId()
      const pair = live.newPairKey()
      sessions.set(sessionId, { playSocketId: socket.id, controllerSocketId: null, status: 'waiting', pair, playClient: clientOf(args[0]) })
      live.register(socket.id, 'play', pair, hello())
      callback({ sessionId })
    })

    // A TV (re)claims its session: after a reconnect, or after a server restart wiped memory.
    socket.on('claim-session', (data: { sessionId: string; client?: string }, callback: (data: { ok?: boolean; error?: string }) => void) => {
      if (typeof callback !== 'function') return
      const sessionId = String(data?.sessionId ?? '')
      const client = clientOf(data)
      let session = sessions.get(sessionId)
      if (!session) {
        if (!/^[A-Z0-9]{6}$/.test(sessionId)) { callback({ error: 'Session not found' }); return }
        session = { playSocketId: null, controllerSocketId: null, status: 'waiting', pair: live.newPairKey() }
        sessions.set(sessionId, session)
      }
      if (alive(session.playSocketId) && session.playClient !== client) { callback({ error: 'Session already has a play screen' }); return }
      clearTimeout(session.dropTimer)
      session.playSocketId = socket.id
      session.playClient = client
      live.register(socket.id, 'play', session.pair, hello())
      if (session.controllerSocketId) socket.emit('controller-connected')
      callback({ ok: true })
    })

    socket.on('join-session', (data: { sessionId: string; client?: string }, callback: (data: { ok?: boolean; error?: string }) => void) => {
      if (typeof callback !== 'function') return
      const session = sessions.get(String(data?.sessionId ?? ''))
      const client = clientOf(data)
      if (!session) { callback({ error: 'Session not found' }); return }
      // The same phone coming back (new socket, same tab) takes its seat even if the old socket
      // has not timed out yet; a different phone is refused while the seat is taken.
      if (alive(session.controllerSocketId) && session.controllerClient !== client) { callback({ error: 'Session already has a controller' }); return }
      session.controllerSocketId = socket.id
      session.controllerClient = client
      session.status = 'connected'
      live.register(socket.id, 'controller', session.pair, hello())
      if (session.playSocketId) io.to(session.playSocketId).emit('controller-connected')
      callback({ ok: true })
    })

    socket.on('pump', (data: { sessionId: string }) => {
      const session = sessions.get(data.sessionId)
      if (!session || session.controllerSocketId !== socket.id) return
      live.countPump(socket.id)
      if (session.playSocketId) io.to(session.playSocketId).emit('pump')
    })

    socket.on('game-start', (data: { sessionId: string }) => {
      const session = sessions.get(data.sessionId)
      if (!session || session.controllerSocketId !== socket.id) return
      if (session.playSocketId) io.to(session.playSocketId).emit('game-start')
      socket.emit('game-started')
    })

    socket.on('game-over', (data: { sessionId: string }) => {
      const session = sessions.get(data.sessionId)
      if (!session || session.playSocketId !== socket.id) return
      live.countGame([session.playSocketId, session.controllerSocketId])
      if (session.controllerSocketId) io.to(session.controllerSocketId).emit('game-over')
    })

    socket.on('game-reset', (data: { sessionId: string }) => {
      const session = sessions.get(data.sessionId)
      if (!session || session.controllerSocketId !== socket.id) return
      if (session.playSocketId) io.to(session.playSocketId).emit('game-reset')
    })

    // ─── Network viewer ───────────────────────────────────────────────────
    // Each socket learns its own path. The paired screen (TV ⇄ the phone that scanned its QR)
    // also gets this socket's city and edge so both can draw the whole route. Never the IP.
    socket.on('net:hello', (callback: (data: unknown) => void) => {
      if (typeof callback !== 'function') return
      callback(hello())
    })

    socket.on('net:ping', (callback: () => void) => {
      if (typeof callback === 'function') callback()
    })

    socket.on('net:stats', (stats: RttStats) => {
      const rtt: RttStats = {
        mean: Number(stats?.mean) || 0,
        p95: Number(stats?.p95) || 0,
        last: Number(stats?.last) || 0,
        n: Number(stats?.n) || 0,
      }
      live.updateRtt(socket.id, rtt)
      for (const session of sessions.values()) {
        const role = roleIn(session)
        if (!role) continue
        const peer = role === 'play' ? session.controllerSocketId : session.playSocketId
        if (!peer) continue
        const h = hello()
        const out: PeerStats = { ...rtt, role, geo: h.self.geo, edge: h.edge }
        io.to(peer).emit('net:peer-stats', out)
      }
    })

    socket.on('disconnect', () => {
      live.unregister(socket.id)
      for (const [sessionId, session] of sessions.entries()) {
        if (session.controllerSocketId === socket.id) {
          session.controllerSocketId = null
          session.status = 'waiting'
          if (session.playSocketId) io.to(session.playSocketId).emit('controller-disconnected')
        }
        if (session.playSocketId === socket.id) {
          session.playSocketId = null
          clearTimeout(session.dropTimer)
          session.dropTimer = setTimeout(() => {
            if (session.playSocketId) return
            if (session.controllerSocketId) io.to(session.controllerSocketId).emit('play-disconnected')
            sessions.delete(sessionId)
          }, PLAY_GRACE_MS)
        }
      }
    })
  })

  httpServer.listen(port, hostname, () => {
    console.log(`> Ready on http://${hostname}:${port}`)
  })
})

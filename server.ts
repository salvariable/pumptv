import { createServer, IncomingMessage, ServerResponse } from 'http'
import { parse } from 'url'
import next from 'next'
import { Server } from 'socket.io'
import { buildHello, initNet, placeFor, serverPoint } from './net/server-net'
import * as live from './net/live'
import { attachRooms, topScores } from './game/rooms'
import type { PeerStats, RttStats } from './src/lib/net-types'

const dev = process.env.NODE_ENV !== 'production'
const hostname = '0.0.0.0'
const port = parseInt(process.env.PORT ?? '3000', 10)

const app = next({ dev, hostname, port })
const handle = app.getRequestHandler()

app.prepare().then(async () => {
  await initNet()

  // Scores are written by the server when a round ends (see game/rooms.ts), never posted by a client.
  const httpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.method === 'GET' && req.url === '/api/scores') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(topScores()))
      return
    }
    handle(req, res, parse(req.url!, true))
  })

  const io = new Server(httpServer, { cors: { origin: '*' }, path: '/socket.io' })

  const rooms = attachRooms(io, {
    hello: socket => buildHello(socket.handshake.headers, socket.handshake.address),
    place: socket => placeFor(socket.handshake.headers, socket.handshake.address),
  })

  // Dashboard watchers get a fresh snapshot every 2 s while anyone is looking.
  setInterval(() => {
    if (io.sockets.adapter.rooms.get('dashboard')?.size) {
      io.to('dashboard').emit('dashboard:update', live.snapshot(serverPoint()))
    }
  }, 2000)

  io.on('connection', (socket) => {
    const hello = () => buildHello(socket.handshake.headers, socket.handshake.address)

    socket.on('dashboard:watch', () => {
      socket.join('dashboard')
      socket.emit('dashboard:update', live.snapshot(serverPoint()))
    })

    // ─── Network viewer ───────────────────────────────────────────────────
    // Each socket learns its own path. The paired screen (TV ⇄ the phone that scanned its QR)
    // also gets this socket's city and edge so both can draw the whole route. Never the IP.
    socket.on('net:hello', (callback: (data: unknown) => void) => {
      if (typeof callback === 'function') callback(hello())
    })

    // The ack carries the server clock, so each screen can estimate its offset (NTP-style)
    // and both agree on when a countdown ends and how long a tap took one way.
    socket.on('net:ping', (callback: (serverNow: number) => void) => {
      if (typeof callback === 'function') callback(Date.now())
    })

    socket.on('net:stats', (stats: RttStats) => {
      const rtt: RttStats = {
        mean: Number(stats?.mean) || 0,
        p95: Number(stats?.p95) || 0,
        last: Number(stats?.last) || 0,
        n: Number(stats?.n) || 0,
      }
      live.updateRtt(socket.id, rtt)
      const seat = rooms.peerOf(socket.id)
      if (!seat?.peer) return
      const h = hello()
      const out: PeerStats = { ...rtt, role: seat.role, geo: h.self.geo, edge: h.edge }
      io.to(seat.peer).emit('net:peer-stats', out)
    })

    socket.on('disconnect', () => live.unregister(socket.id))
  })

  httpServer.listen(port, hostname, () => {
    console.log(`> Ready on http://${hostname}:${port}`)
  })
})

// Rooms: the server owns one state per TV + phone pair and broadcasts it, versioned, to both.
// Screens only send intents (go to a view, play, pump, save initials). A screen that reloads,
// navigates away or reconnects just receives the current state again, so they cannot drift.

import type { Server, Socket } from 'socket.io'
import * as live from '../net/live'
import {
  balloonAt, cleanName, COUNTDOWN_MS, newGame, PUMP_AMOUNT, ROOM_ID, WIN,
  type BoardEntry, type GameState, type Intent, type RoomState, type Tap, type View,
} from '../src/lib/room'
import type { NetHello } from '../src/lib/net-types'

// A room outlives its TV this long, so going to /dashboard and back, a reload, a laptop
// waking up or a deploy never costs the pairing.
const TV_GRACE_MS = 10 * 60_000
const BOARD_SIZE = 10
const SCORES_MAX = 50
const VIEWS: View[] = ['game', 'leaderboard', 'network']
const EPOCH = Math.random().toString(36).slice(2, 8)

interface Room {
  id: string
  v: number
  view: View
  game: GameState
  tap: Tap | null
  pair: string // random key that groups the two screens on /dashboard
  tvSocket: string | null
  phoneSocket: string | null
  phoneClient?: string
  phonePlace: string | null
  tvGone?: ReturnType<typeof setTimeout>
  countdown?: ReturnType<typeof setTimeout>
}

type Role = 'play' | 'controller'

const rooms = new Map<string, Room>()
const seats = new Map<string, { room: Room; role: Role }>() // socket.id → where it sits
const scores: BoardEntry[] = []

const newId = () => {
  let id
  do id = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0')
  while (rooms.has(id))
  return id
}

function createRoom(id: string): Room {
  const room: Room = { id, v: 0, view: 'game', game: newGame(), tap: null, pair: live.newPairKey(), tvSocket: null, phoneSocket: null, phonePlace: null }
  rooms.set(id, room)
  return room
}

function stateOf(r: Room): RoomState {
  return {
    id: r.id, epoch: EPOCH, v: r.v, view: r.view,
    tv: !!r.tvSocket, phone: !!r.phoneSocket,
    game: r.game, tap: r.tap, board: scores.slice(0, BOARD_SIZE),
  }
}

export function topScores(): BoardEntry[] {
  return scores
}

interface Deps {
  hello: (socket: Socket) => NetHello
  place: (socket: Socket) => string | null
}

export function attachRooms(io: Server, deps: Deps) {
  const broadcast = (r: Room) => {
    r.v++
    const state = stateOf(r)
    for (const id of [r.tvSocket, r.phoneSocket]) if (id) io.to(id).emit('room:state', state)
  }
  const alive = (id: string | null, self: string) => !!id && id !== self && io.sockets.sockets.has(id)

  const leave = (socketId: string) => {
    const seat = seats.get(socketId)
    if (!seat) return
    seats.delete(socketId)
    const r = seat.room
    if (seat.role === 'play' && r.tvSocket === socketId) {
      r.tvSocket = null
      clearTimeout(r.tvGone)
      r.tvGone = setTimeout(() => {
        if (r.tvSocket) return
        clearTimeout(r.countdown)
        if (r.phoneSocket) io.to(r.phoneSocket).emit('room:closed')
        if (r.phoneSocket) seats.delete(r.phoneSocket)
        rooms.delete(r.id)
      }, TV_GRACE_MS)
      broadcast(r)
    }
    if (seat.role === 'controller' && r.phoneSocket === socketId) {
      r.phoneSocket = null
      broadcast(r)
    }
  }

  const sit = (socket: Socket, r: Room, role: Role) => {
    if (seats.get(socket.id)?.room !== r) leave(socket.id)
    seats.set(socket.id, { room: r, role })
    live.register(socket.id, role, r.pair, deps.hello(socket))
  }

  const apply = (r: Room, role: Role, intent: Intent) => {
    const now = Date.now()
    const g = r.game
    switch (intent?.type) {
      case 'view': {
        if (!VIEWS.includes(intent.view)) return
        // A round in progress keeps both screens on the balloon.
        if (g.phase === 'countdown' || g.phase === 'playing') return
        r.view = intent.view
        break
      }
      case 'play': {
        // Never start a round one of the screens cannot see.
        if (!r.tvSocket || !r.phoneSocket) return
        if (g.phase !== 'lobby' && g.phase !== 'won') return
        r.game = { ...newGame(), phase: 'countdown', startsAt: now + COUNTDOWN_MS }
        r.view = 'game'
        clearTimeout(r.countdown)
        r.countdown = setTimeout(() => {
          if (r.game.phase !== 'countdown') return
          r.game = { ...r.game, phase: 'playing', size: 0, at: r.game.startsAt! }
          broadcast(r)
        }, COUNTDOWN_MS)
        break
      }
      case 'pump': {
        if (role !== 'controller') return
        // One-way phone → server from the phone's synced clock; ignored until it looks sane.
        const up = typeof intent.sentAt === 'number' ? now - intent.sentAt : NaN
        r.tap = { seq: (r.tap?.seq ?? 0) + 1, up: up >= 0 && up < 5000 ? up : null, serverAt: now }
        live.countPump(r.phoneSocket!)
        if (g.phase === 'playing') {
          const size = balloonAt(g, now) + PUMP_AMOUNT
          if (size >= WIN) {
            r.game = { ...g, phase: 'won', size: WIN, at: now, pumps: g.pumps + 1, timeMs: now - g.startsAt! }
            live.countGame([r.tvSocket, r.phoneSocket])
          } else {
            r.game = { ...g, size, at: now, pumps: g.pumps + 1 }
          }
        }
        break
      }
      case 'save-name': {
        if (role !== 'controller' || g.phase !== 'won' || g.saved || g.timeMs == null) return
        const entry: BoardEntry = { name: cleanName(intent.name), timeMs: g.timeMs, pumps: g.pumps, place: r.phonePlace, timestamp: now }
        scores.push(entry)
        scores.sort((a, b) => a.timeMs - b.timeMs)
        if (scores.length > SCORES_MAX) scores.pop()
        const rank = scores.indexOf(entry) + 1
        r.game = { ...g, saved: { name: entry.name, rank: rank || SCORES_MAX + 1, timestamp: now } }
        r.view = 'leaderboard'
        // The board changed for everyone.
        for (const other of rooms.values()) if (other !== r) broadcast(other)
        break
      }
      default:
        return
    }
    broadcast(r)
  }

  io.on('connection', socket => {
    const clientOf = (data: unknown) => {
      const c = (data as { client?: unknown } | null)?.client
      return typeof c === 'string' ? c.slice(0, 40) : undefined
    }

    // A TV opens its room, or takes it back after a reload, a navigation or a server restart.
    socket.on('room:tv', (data: { roomId?: string }, cb: (res: { roomId: string }) => void) => {
      if (typeof cb !== 'function') return
      const want = String(data?.roomId ?? '').toUpperCase()
      // An unknown but well-formed code is recreated, so the phone's URL keeps working after a deploy.
      const r = rooms.get(want) ?? createRoom(ROOM_ID.test(want) ? want : newId())
      // The newest TV wins (the same tab after a reload, or the user moving to another screen).
      if (alive(r.tvSocket, socket.id)) {
        io.to(r.tvSocket!).emit('room:replaced')
        seats.delete(r.tvSocket!)
      }
      clearTimeout(r.tvGone)
      sit(socket, r, 'play')
      r.tvSocket = socket.id
      cb({ roomId: r.id })
      broadcast(r)
    })

    socket.on('room:phone', (data: { roomId?: string; client?: string }, cb: (res: { ok?: boolean; error?: string }) => void) => {
      if (typeof cb !== 'function') return
      const r = rooms.get(String(data?.roomId ?? '').toUpperCase())
      const client = clientOf(data)
      if (!r) { cb({ error: 'Room not found' }); return }
      // The same phone coming back (new socket, same tab) takes its seat; another phone is refused.
      if (alive(r.phoneSocket, socket.id) && r.phoneClient !== client) { cb({ error: 'This room already has a phone' }); return }
      if (r.phoneSocket && r.phoneSocket !== socket.id) seats.delete(r.phoneSocket)
      sit(socket, r, 'controller')
      r.phoneSocket = socket.id
      r.phoneClient = client
      r.phonePlace = deps.place(socket)
      cb({ ok: true })
      broadcast(r)
    })

    socket.on('room:intent', (intent: Intent) => {
      const seat = seats.get(socket.id)
      if (seat) apply(seat.room, seat.role, intent)
    })

    socket.on('disconnect', () => leave(socket.id))
  })

  /** The other screen of this socket's room, for relaying network stats. */
  return {
    peerOf(socketId: string): { role: Role; peer: string | null } | null {
      const seat = seats.get(socketId)
      if (!seat) return null
      return { role: seat.role, peer: seat.role === 'play' ? seat.room.phoneSocket : seat.room.tvSocket }
    },
  }
}

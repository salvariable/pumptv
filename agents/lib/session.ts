import { io, Socket } from 'socket.io-client'
import { balloonAt, DECAY_MS, PUMP_AMOUNT as ROOM_PUMP, WIN, type RoomState } from '../../src/lib/room'

export const SERVER_URL = `http://localhost:${process.env.PORT ?? '3000'}`

export const PUMP_AMOUNT = ROOM_PUMP
export const DECAY_AMOUNT = 1
export const DECAY_INTERVAL_MS = DECAY_MS
export const WIN_THRESHOLD = WIN

export interface AgentRunResult {
  name: string
  passed: boolean
  lines: string[]
  metrics: Record<string, number>
}

export interface AgentSession {
  sessionId: string
  playSocket: Socket
  controllerSocket: Socket
  /** Taps the TV socket has seen, in or out of a round. */
  receivedPumps: () => number
  /** Balloon size from the room state the TV socket last received. */
  balloon: () => number
  startGame: () => Promise<void>
  pump: (delayMs?: number) => void
  cleanup: () => void
}

function connect(url: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = io(url, { path: '/socket.io', reconnection: false })
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })
}

/** Resolves with the first room state seen by `socket` that matches `pred`. */
export function waitForState(socket: Socket, pred: (s: RoomState) => boolean, timeoutMs = 5000): Promise<RoomState> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off('room:state', on); reject(new Error('Timeout waiting for room state')) }, timeoutMs)
    const on = (s: RoomState) => {
      if (!pred(s)) return
      clearTimeout(timer)
      socket.off('room:state', on)
      resolve(s)
    }
    socket.on('room:state', on)
  })
}

/** A TV socket and a phone socket in one room, speaking the same protocol as the browser. */
export async function createAgentSession(): Promise<AgentSession> {
  const playSocket = await connect(SERVER_URL)
  let latest: RoomState | null = null
  playSocket.on('room:state', (s: RoomState) => { latest = s })

  const sessionId = await new Promise<string>(resolve => {
    playSocket.emit('room:tv', {}, ({ roomId }: { roomId: string }) => resolve(roomId))
  })

  const controllerSocket = await connect(SERVER_URL)
  const paired = waitForState(playSocket, s => s.phone)
  await new Promise<void>((resolve, reject) => {
    controllerSocket.emit('room:phone', { roomId: sessionId, client: `agent-${Math.random().toString(36).slice(2, 8)}` },
      (res: { ok?: boolean; error?: string }) => (res.ok ? resolve() : reject(new Error(res.error))))
  })
  await paired

  const session: AgentSession = {
    sessionId,
    playSocket,
    controllerSocket,
    receivedPumps: () => latest?.tap?.seq ?? 0,
    balloon: () => (latest ? balloonAt(latest.game, Date.now()) : 0),
    startGame: async () => {
      const playing = waitForState(playSocket, s => s.game.phase === 'playing', 6000)
      controllerSocket.emit('room:intent', { type: 'play' })
      await playing
    },
    pump: (delayMs = 0) => {
      const send = () => session.controllerSocket.emit('room:intent', { type: 'pump', sentAt: Date.now() })
      if (delayMs > 0) setTimeout(send, delayMs)
      else send()
    },
    cleanup: () => {
      playSocket.disconnect()
      session.controllerSocket.disconnect()
    },
  }
  return session
}

/** Offline estimate with the same math as the server (src/lib/room.ts), for agents that plan ahead. */
export function simulateBalloon(pumps: number, elapsedMs: number): number {
  return Math.max(0, Math.min(WIN_THRESHOLD, pumps * PUMP_AMOUNT - (elapsedMs / DECAY_INTERVAL_MS) * DECAY_AMOUNT))
}

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export function fmt(label: string, value: string): string {
  return `  ${label.padEnd(18)} ${value}`
}

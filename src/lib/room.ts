// The room: one state for a TV and its phone, owned by the server.
// Both screens render from it and send intents; neither keeps its own copy of the game.
// Shared by server.ts and the client, so the balloon math is the same on both sides.

export const WIN = 100
export const PUMP_AMOUNT = 3
/** The balloon loses one unit every DECAY_MS while a round is on. */
export const DECAY_MS = 140
export const COUNTDOWN_MS = 3000

export type View = 'game' | 'leaderboard' | 'network'
export type Phase = 'lobby' | 'countdown' | 'playing' | 'won'

export interface BoardEntry {
  name: string
  timeMs: number
  pumps: number
  place: string | null
  timestamp: number
}

export interface GameState {
  phase: Phase
  /** Balloon size at server time `at`; it decays continuously from there while playing. */
  size: number
  at: number
  pumps: number
  /** Server time the round starts (end of the 3·2·1). */
  startsAt: number | null
  /** Set on a win, by the server. */
  timeMs: number | null
  saved: { name: string; rank: number; timestamp: number } | null
}

/** The last tap from the phone, in or out of a round, so the TV can draw its trip. */
export interface Tap {
  seq: number
  /** Phone → server, from the phone's synced clock; null until the phone has synced. */
  up: number | null
  serverAt: number
}

export interface RoomState {
  id: string
  /** Changes when the server restarts, so a client accepts a lower `v` after a deploy. */
  epoch: string
  v: number
  view: View
  tv: boolean
  phone: boolean
  game: GameState
  tap: Tap | null
  board: BoardEntry[]
}

export type Intent =
  | { type: 'view'; view: View }
  | { type: 'play' }
  | { type: 'pump'; sentAt?: number }
  | { type: 'save-name'; name: string }

export function balloonAt(game: GameState, t: number): number {
  if (game.phase === 'won') return WIN
  if (game.phase !== 'playing') return 0
  return Math.max(0, game.size - Math.max(0, t - game.at) / DECAY_MS)
}

export function newGame(): GameState {
  return { phase: 'lobby', size: 0, at: 0, pumps: 0, startsAt: null, timeMs: null, saved: null }
}

export const ROOM_ID = /^[A-Z0-9]{6}$/

export function cleanName(raw: unknown): string {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || '???'
}

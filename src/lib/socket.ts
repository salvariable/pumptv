import { io, Socket } from 'socket.io-client'

let socket: Socket | null = null

export function getSocket(): Socket {
  if (!socket) {
    socket = io({ path: '/socket.io', autoConnect: true })
  }
  return socket
}

/** Stable id for this tab, so a screen that reconnects can take its place in the session back. */
export function getClientId(): string {
  try {
    let id = sessionStorage.getItem('pumptv-client')
    if (!id) { id = Math.random().toString(36).slice(2, 12); sessionStorage.setItem('pumptv-client', id) }
    return id
  } catch {
    return (window as unknown as { __pumptvClient?: string }).__pumptvClient ??= Math.random().toString(36).slice(2, 12)
  }
}

// ─── Server clock ───────────────────────────────────────────────────────────
// Every net:ping ack carries the server's Date.now(). Assuming the trip is symmetric, the server
// read its clock half an RTT after we sent: offset = serverNow − (sentAt + rtt/2). The sample with
// the lowest RTT of the last 10 is the least distorted one, so that is the offset we use.

const clockSamples: { rtt: number; offset: number }[] = []
let clockOffset: number | null = null

export function addClockSample(serverNow: number, sentAt: number, rtt: number) {
  clockSamples.push({ rtt, offset: serverNow - (sentAt + rtt / 2) })
  if (clockSamples.length > 10) clockSamples.shift()
  clockOffset = clockSamples.reduce((best, s) => (s.rtt < best.rtt ? s : best)).offset
}

/** Our best guess of the server's clock right now. */
export function serverNow(): number {
  return Date.now() + (clockOffset ?? 0)
}

export function clockSynced(): boolean {
  return clockOffset != null
}

export function clockOffsetMs(): number | null {
  return clockOffset
}

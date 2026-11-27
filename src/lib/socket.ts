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

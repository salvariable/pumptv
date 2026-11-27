'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getClientId, getSocket } from '@/lib/socket'
import type { Intent, RoomState } from '@/lib/room'

export type RoomStatus = 'connecting' | 'ready' | 'error' | 'replaced' | 'closed'

const ROOM_KEY = 'pumptv-room'

function rememberedRoom(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get('room')
  if (fromUrl) return fromUrl.toUpperCase()
  try { return sessionStorage.getItem(ROOM_KEY) } catch { return null }
}

function remember(roomId: string) {
  try { sessionStorage.setItem(ROOM_KEY, roomId) } catch { /* private mode: the URL still has it */ }
  const url = new URL(window.location.href)
  if (url.searchParams.get('room') !== roomId) {
    url.searchParams.set('room', roomId)
    window.history.replaceState(null, '', url)
  }
}

/** Forget the room this tab was showing, so /play opens a new one. */
export function forgetRoom() {
  try { sessionStorage.removeItem(ROOM_KEY) } catch { /* ignore */ }
}

/**
 * Sits this screen in a room and keeps the room's state, as the server broadcasts it.
 * The TV opens (or takes back) its room: the code lives in the URL and sessionStorage, so a reload
 * or a trip to /dashboard comes back to the same room instead of making a new QR.
 * The phone joins the room in its URL, and retries for a while after a deploy until the TV is back.
 */
export function useRoom(role: 'tv' | 'phone', phoneRoomId?: string) {
  const [state, setState] = useState<RoomState | null>(null)
  const [roomId, setRoomId] = useState<string | null>(phoneRoomId ?? null)
  const [status, setStatus] = useState<RoomStatus>('connecting')
  const [error, setError] = useState('')
  const joinRef = useRef<(retries?: number) => void>(() => {})

  useEffect(() => {
    const socket = getSocket()
    let current = phoneRoomId ?? null
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    const join = (retries = 0) => {
      clearTimeout(retryTimer)
      if (role === 'tv') {
        socket.emit('room:tv', { roomId: current ?? rememberedRoom() }, ({ roomId: id }: { roomId: string }) => {
          current = id
          remember(id)
          setRoomId(id)
          setStatus('ready')
        })
        return
      }
      socket.emit('room:phone', { roomId: current, client: getClientId() }, (res: { ok?: boolean; error?: string }) => {
        if (res.ok) { setStatus('ready'); return }
        if (res.error === 'Room not found' && retries > 0) {
          retryTimer = setTimeout(() => join(retries - 1), 1500)
          return
        }
        setError(res.error ?? 'Could not join')
        setStatus('error')
      })
    }
    joinRef.current = join
    join()

    // A new socket after sleep, a network change or a deploy: sit down again.
    const rejoin = () => join(10)
    socket.io.on('reconnect', rejoin)

    const onState = (s: RoomState) => {
      if (current && s.id !== current) return
      setState(prev => (!prev || prev.epoch !== s.epoch || s.v > prev.v ? s : prev))
    }
    const onReplaced = () => setStatus('replaced')
    const onClosed = () => { setState(null); setStatus('closed') }
    socket.on('room:state', onState)
    socket.on('room:replaced', onReplaced)
    socket.on('room:closed', onClosed)

    return () => {
      clearTimeout(retryTimer)
      socket.io.off('reconnect', rejoin)
      socket.off('room:state', onState)
      socket.off('room:replaced', onReplaced)
      socket.off('room:closed', onClosed)
    }
  }, [role, phoneRoomId])

  const send = useCallback((intent: Intent) => {
    getSocket().emit('room:intent', intent)
  }, [])

  const retry = useCallback(() => {
    setStatus('connecting')
    joinRef.current(5)
  }, [])

  return { state, roomId, status, error, send, retry }
}

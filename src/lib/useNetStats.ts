'use client'
import { useEffect, useState } from 'react'
import { getSocket } from '@/lib/socket'
import type { NetHello, PeerStats, RttStats } from '@/lib/net-types'

const PING_EVERY_MS = 2000
const WINDOW = 20

function summarize(samples: number[]): RttStats | null {
  if (samples.length === 0) return null
  const sorted = [...samples].sort((a, b) => a - b)
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length
  const p95 = sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)]
  return { mean, p95, last: samples[samples.length - 1], n: samples.length }
}

/**
 * Pings the server over Socket.IO every 2 s (ack round trip), keeps the last 20 RTTs
 * and shares mean/p95 with the other screen of the session. Only latency travels
 * between players; location stays with each client.
 */
export function useNetStats() {
  const [hello, setHello] = useState<NetHello | null>(null)
  const [own, setOwn] = useState<RttStats | null>(null)
  const [peer, setPeer] = useState<PeerStats | null>(null)

  useEffect(() => {
    const socket = getSocket()
    const samples: number[] = []

    const askHello = () => socket.emit('net:hello', (h: NetHello) => setHello(h))

    const ping = () => {
      if (!socket.connected) return
      const t0 = performance.now()
      socket.timeout(PING_EVERY_MS).emit('net:ping', (err: Error | null) => {
        if (err) return
        samples.push(performance.now() - t0)
        if (samples.length > WINDOW) samples.shift()
        const stats = summarize(samples)
        setOwn(stats)
        if (stats) socket.emit('net:stats', stats)
      })
    }

    const onPeer = (s: PeerStats) => setPeer(s)
    const onPeerGone = () => setPeer(null)

    askHello()
    socket.on('connect', askHello)
    socket.on('net:peer-stats', onPeer)
    socket.on('controller-disconnected', onPeerGone)
    socket.on('play-disconnected', onPeerGone)
    ping()
    const timer = setInterval(ping, PING_EVERY_MS)

    return () => {
      clearInterval(timer)
      socket.off('connect', askHello)
      socket.off('net:peer-stats', onPeer)
      socket.off('controller-disconnected', onPeerGone)
      socket.off('play-disconnected', onPeerGone)
    }
  }, [])

  return { hello, own, peer }
}

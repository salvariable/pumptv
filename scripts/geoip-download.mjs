// Downloads the free DB-IP Lite City database (CC BY 4.0, no account) to data/.
// DB-IP publishes one file per month; try this month, then last month.
// Usage: npm run geoip            (always downloads)
//        node scripts/geoip-download.mjs --if-missing   (used by `npm run build`: skips when
//        the file exists and never fails the build; the card then says "sin base GeoIP")
import { mkdirSync, createWriteStream, renameSync, existsSync } from 'fs'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { createGunzip } from 'zlib'
import path from 'path'

const out = process.env.GEOIP_DB ?? path.join(process.cwd(), 'data', 'dbip-city-lite.mmdb')
const ifMissing = process.argv.includes('--if-missing')
if (ifMissing && existsSync(out)) {
  console.log(`[geoip] ${out} already present, skipping`)
  process.exit(0)
}
mkdirSync(path.dirname(out), { recursive: true })

const now = new Date()
const months = [0, 1].map(back => {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
})

for (const ym of months) {
  const url = `https://download.db-ip.com/free/dbip-city-lite-${ym}.mmdb.gz`
  const res = await fetch(url).catch(err => ({ ok: false, status: err.message }))
  if (!res.ok) { console.log(`[geoip] ${url} → ${res.status}`); continue }
  const tmp = `${out}.part`
  await pipeline(Readable.fromWeb(res.body), createGunzip(), createWriteStream(tmp))
  renameSync(tmp, out)
  console.log(`[geoip] saved ${ym} to ${out}`)
  process.exit(0)
}
console.error('[geoip] no DB-IP Lite file found for this or last month')
process.exit(ifMissing ? 0 : 1)

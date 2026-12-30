// Server HTTP sederhana (hanya baca) untuk folder pembaruan di PC server. PC lain mengunduh
// `latest.yml` dan installer dari sini. Tanpa dependensi: cukup node:http.
import { createReadStream, mkdirSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join, normalize, resolve, sep } from 'node:path'

const TYPES: Record<string, string> = {
  '.yml': 'text/yaml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.blockmap': 'application/octet-stream',
  '.exe': 'application/octet-stream'
}

let server: Server | null = null

/** Path file di dalam folder, atau null bila mencoba keluar dari folder / bukan file. */
export function resolveInside(root: string, urlPath: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0])
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const base = resolve(root)
  const target = resolve(join(base, normalize(decoded)))
  if (target !== base && !target.startsWith(base + sep)) return null
  try {
    return statSync(target).isFile() ? target : null
  } catch {
    return null
  }
}

/** Mulai menyajikan `dir`. Port yang sudah terpakai hanya dicatat, bukan membuat aplikasi gagal. */
export function startUpdateServer(dir: string, port: number): Promise<void> {
  return stopUpdateServer().then(
    () =>
      new Promise<void>((done) => {
        mkdirSync(dir, { recursive: true })
        const s = createServer((req, res) => {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405, { Allow: 'GET, HEAD' }).end()
            return
          }
          const file = resolveInside(dir, req.url ?? '/')
          if (!file) {
            res.writeHead(404).end('Tidak ditemukan')
            return
          }
          const size = statSync(file).size
          const ext = file.slice(file.lastIndexOf('.')).toLowerCase()
          const headers: Record<string, string | number> = {
            'Content-Type': TYPES[ext] ?? 'application/octet-stream',
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-cache'
          }
          // Unduhan sebagian (differential download electron-updater).
          const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
          let start = 0
          let end = size - 1
          let status = 200
          if (range && (range[1] || range[2])) {
            if (range[1]) {
              start = Number(range[1])
              if (range[2]) end = Math.min(Number(range[2]), size - 1)
            } else {
              start = Math.max(size - Number(range[2]), 0)
            }
            if (start > end || start >= size) {
              res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
              return
            }
            status = 206
            headers['Content-Range'] = `bytes ${start}-${end}/${size}`
          }
          headers['Content-Length'] = end - start + 1
          res.writeHead(status, headers)
          if (req.method === 'HEAD') return void res.end()
          createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res)
        })
        s.on('error', (err) => {
          console.warn(`[update-server] tidak bisa mendengarkan di port ${port}:`, (err as Error).message)
          if (server === s) server = null
          done()
        })
        s.listen(port, '0.0.0.0', () => {
          server = s
          done()
        })
      })
  )
}

export function stopUpdateServer(): Promise<void> {
  const s = server
  server = null
  if (!s) return Promise.resolve()
  return new Promise((done) => {
    s.close(() => done())
    s.closeAllConnections()
  })
}

export const isUpdateServerRunning = (): boolean => server !== null

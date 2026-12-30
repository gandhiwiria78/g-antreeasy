import { BrowserWindow } from 'electron'
import { hostname } from 'node:os'
import { IPC } from '@shared/api'
import type { QueueEvent } from '@shared/queue'
import type { AppConfig, DbConfig, DbStatus, ProbeResult } from '@shared/types'
import { QueueListener } from '../queue/listener'
import { runMigrations } from './migrate'
import {
  buildPool,
  closePool,
  describeDbError,
  getPool,
  listCounters,
  listenerConnection,
  serverVersion,
  setPool
} from './pool'
import { ensureServer, isServerStarted, stopServer } from './server'

const IDLE: DbStatus = {
  connected: false,
  reconnecting: false,
  attempt: 0,
  message: 'Belum dikonfigurasi',
  appliedMigrations: []
}
let status: DbStatus = IDLE

function setStatus(next: DbStatus): DbStatus {
  status = next
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.evDbStatus, status)
  return status
}

export function getDbStatus(): DbStatus {
  return status
}

function broadcastEvent(event: QueueEvent): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.evQueue, event)
}

function broadcastSettingsChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.evSettings)
}

// ---------------------------------------------------------------------------
// Supervisor koneksi. Setiap putus (gagal konek awal, server mati, LAN putus) memicu
// sambung ulang penuh: server bawaan (bila PC ini server) → pool → migrasi → LISTEN.
// `generation` membatalkan percobaan lama ketika konfigurasi diganti atau aplikasi keluar.
// ---------------------------------------------------------------------------

const RETRY_MAX_MS = 10_000
let generation = 0
let attempt = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null
let listener: QueueListener | null = null

async function teardown(): Promise<void> {
  const l = listener
  listener = null
  await l?.stop()
  await closePool()
}

function scheduleRetry(config: AppConfig, gen: number, reason: string): DbStatus {
  attempt++
  const delay = Math.min(1000 * 2 ** (attempt - 1), RETRY_MAX_MS)
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = setTimeout(() => {
    retryTimer = null
    if (gen === generation) void attemptConnect(config, gen)
  }, delay)
  return setStatus({
    connected: false,
    reconnecting: true,
    attempt,
    message: `${reason.replace(/\.$/, '')} — menyambung ulang dalam ${Math.round(delay / 1000)} detik`,
    appliedMigrations: []
  })
}

async function attemptConnect(config: AppConfig, gen: number): Promise<DbStatus> {
  try {
    if (config.server.enabled) await ensureServer(config.db)
    const pool = buildPool(config.db, `antrian-cu/${config.role}/${hostname()}`)
    setPool(pool)
    const applied = await runMigrations(pool)

    const next = new QueueListener({
      connection: listenerConnection(config.db, `antrian-cu/${config.role}/${hostname()}/listen`),
      onEvent: broadcastEvent,
      onSettingsChanged: broadcastSettingsChanged,
      onDown: (err) => {
        if (gen !== generation) return
        console.warn('[db] koneksi realtime putus:', err.message)
        void teardown().then(() => {
          if (gen === generation) scheduleRetry(config, gen, 'Koneksi ke server terputus')
        })
      }
    })
    await next.start()
    if (gen !== generation) {
      await next.stop()
      return status
    }
    listener = next
    attempt = 0
    const where = config.server.enabled ? 'server lokal (PC ini)' : config.db.host
    return setStatus({
      connected: true,
      reconnecting: false,
      attempt: 0,
      message: `Terhubung ke ${where}`,
      appliedMigrations: applied
    })
  } catch (err) {
    await teardown()
    if (gen !== generation) return status
    return scheduleRetry(config, gen, describeDbError(err))
  }
}

/** Sambungkan PC ini ke server sesuai konfigurasi; terus mencoba ulang sampai berhasil. */
export async function connectDb(config: AppConfig): Promise<DbStatus> {
  const gen = ++generation
  attempt = 0
  if (retryTimer) clearTimeout(retryTimer)
  await teardown()
  if (!config.server.enabled && isServerStarted()) await stopServer()
  if (!config.role) return setStatus(IDLE)
  setStatus({ ...IDLE, message: 'Menghubungkan ke server…' })
  return attemptConnect(config, gen)
}

/** Hentikan semua koneksi & percobaan ulang (saat aplikasi keluar). */
export async function disconnectDb(): Promise<void> {
  generation++
  if (retryTimer) clearTimeout(retryTimer)
  await teardown()
}

/** Dipakai layar Setup: tes koneksi ke DB yang diisi di form, siapkan skema, ambil daftar loket. */
export async function probeDb(input: DbConfig, asServer: boolean): Promise<ProbeResult> {
  const db = asServer ? { ...input, host: '127.0.0.1' } : input
  try {
    if (asServer) await ensureServer(db)
  } catch (err) {
    return { ok: false, message: describeDbError(err), counters: [] }
  }

  const pool = buildPool(db, `antrian-cu/setup/${hostname()}`)
  try {
    const version = await serverVersion(pool)
    await runMigrations(pool)
    const counters = await listCounters(pool)
    return { ok: true, message: `Terhubung — PostgreSQL ${version}`, serverVersion: version, counters }
  } catch (err) {
    return { ok: false, message: describeDbError(err), counters: [] }
  } finally {
    await pool.end().catch(() => undefined)
  }
}

export async function currentCounters(): ReturnType<typeof listCounters> {
  return listCounters(getPool())
}

export { isServerStarted, stopServer }

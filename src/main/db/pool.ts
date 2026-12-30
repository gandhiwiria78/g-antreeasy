import pg from 'pg'
import type { CounterOption, DbConfig } from '@shared/types'

// Semua PC memakai zona waktu yang sama supaya current_date (reset nomor harian) konsisten.
export const DB_TIMEZONE = 'Asia/Jakarta'

// Kolom DATE dikembalikan apa adanya ('YYYY-MM-DD'), bukan Date JS yang bergeser zona waktu.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value)
// bigint (id tiket, COUNT) aman sebagai number untuk skala antrian.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value))
// Waktu sebagai string ISO: sama bentuknya lewat IPC maupun payload NOTIFY (JSON).
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (value) => new Date(value).toISOString())

let pool: pg.Pool | null = null

export function buildPool(db: DbConfig, appName: string, max = 5): pg.Pool {
  const p = new pg.Pool({
    host: db.host,
    port: db.port,
    database: db.database,
    user: db.user,
    password: db.password,
    application_name: appName,
    options: `-c TimeZone=${DB_TIMEZONE}`,
    max,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000
  })
  // Tanpa handler ini, koneksi idle yang putus (server restart / LAN dicabut) membuat main process crash.
  p.on('error', (err) => console.error('[db] idle client error:', err.message))
  return p
}

/** Konfigurasi koneksi tunggal (dipakai listener LISTEN/NOTIFY). */
export function listenerConnection(db: DbConfig, appName: string): pg.ClientConfig {
  return {
    host: db.host,
    port: db.port,
    database: db.database,
    user: db.user,
    password: db.password,
    application_name: appName,
    options: `-c TimeZone=${DB_TIMEZONE}`
  }
}

export function setPool(p: pg.Pool | null): void {
  pool = p
}

export function getPool(): pg.Pool {
  if (!pool) throw new Error('Database belum terhubung')
  return pool
}

export async function closePool(): Promise<void> {
  const p = pool
  pool = null
  if (p) await p.end().catch(() => undefined)
}

export async function serverVersion(p: pg.Pool): Promise<string> {
  const { rows } = await p.query<{ server_version: string }>('SHOW server_version')
  return rows[0].server_version
}

export async function listCounters(p: pg.Pool): Promise<CounterOption[]> {
  const { rows } = await p.query<CounterOption>(
    `SELECT c.id, c.name, s.name AS "serviceName", s.prefix
       FROM counters c JOIN services s ON s.id = c.service_id
      WHERE c.active AND s.active
      ORDER BY s.sort_order, c.number`
  )
  return rows
}

/** Ubah error pg/jaringan menjadi pesan yang bisa dibaca operator. */
export function describeDbError(err: unknown): string {
  const e = err as { code?: string; message?: string }
  switch (e.code) {
    case 'ECONNREFUSED':
      return 'Koneksi ditolak — PostgreSQL tidak berjalan atau port diblokir firewall.'
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'Alamat server tidak ditemukan.'
    case 'ETIMEDOUT':
      return 'Waktu koneksi habis — periksa IP server dan jaringan LAN.'
    case '28P01':
      return 'Username atau password database salah.'
    case '3D000':
      return 'Database tidak ditemukan — buat dulu database-nya di server.'
    case '28000':
      return 'Akses ditolak oleh pg_hba.conf — izinkan IP PC ini di server.'
    default:
      return e.message ?? String(err)
  }
}

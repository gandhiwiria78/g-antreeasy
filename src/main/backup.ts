// Backup & pemulihan data antrean. Berkas: JSON terkompres berisi semua tabel data.
// Fungsi menerima pool & folder sebagai parameter agar bisa diuji langsung terhadap PostgreSQL.
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import type pg from 'pg'
import { SETTINGS_CHANNEL } from '@shared/branding'
import { BACKUP_KEEP, BACKUP_NAME, type BackupInfo } from '@shared/backup'
import { AdminError } from './admin'

/** Urutan penting: tabel yang dirujuk foreign key lebih dulu. */
const TABLES = ['services', 'counters', 'users', 'daily_counters', 'tickets', 'call_logs', 'settings'] as const
/** Tabel dengan kolom `id` serial yang urutannya harus disambung setelah pemulihan. */
const SERIAL = ['services', 'counters', 'users', 'tickets', 'call_logs'] as const

const FORMAT = 1

interface BackupFile {
  format: number
  createdAt: string
  migrations: string[]
  tables: Record<string, unknown[]>
}

const pad = (n: number): string => String(n).padStart(2, '0')
const stamp = (d: Date): string =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`

function infoFor(dir: string, name: string): BackupInfo {
  const s = statSync(join(dir, name))
  return { name, size: s.size, createdAt: s.mtime.toISOString(), beforeRestore: name.includes('-sebelum-pulih') }
}

/** Backup terbaru dulu. */
export function listBackups(dir: string): BackupInfo[] {
  try {
    return readdirSync(dir)
      .filter((n) => BACKUP_NAME.test(n))
      .map((n) => infoFor(dir, n))
      .sort((a, b) => b.name.localeCompare(a.name))
  } catch {
    return []
  }
}

/** Hapus backup lama; yang dibuat sebelum pemulihan tidak ikut dihitung / dihapus. */
export function pruneBackups(dir: string, keep = BACKUP_KEEP): void {
  for (const b of listBackups(dir).filter((x) => !x.beforeRestore).slice(keep)) {
    try {
      unlinkSync(join(dir, b.name))
    } catch {
      /* dipakai proses lain; coba lagi besok */
    }
  }
}

export async function createBackup(pool: pg.Pool, dir: string, opts: { beforeRestore?: boolean; now?: Date } = {}): Promise<BackupInfo> {
  const now = opts.now ?? new Date()
  const client = await pool.connect()
  let file: BackupFile
  try {
    // Satu snapshot konsisten untuk semua tabel.
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const tables: Record<string, unknown[]> = {}
    for (const t of TABLES) {
      const { rows } = await client.query<{ rows: unknown[] }>(`SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) AS rows FROM ${t} t`)
      tables[t] = rows[0].rows
    }
    const migrations = (await client.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name')).rows.map((r) => r.name)
    await client.query('COMMIT')
    file = { format: FORMAT, createdAt: now.toISOString(), migrations, tables }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw err
  } finally {
    client.release()
  }

  mkdirSync(dir, { recursive: true })
  const name = `antrian-${stamp(now)}${opts.beforeRestore ? '-sebelum-pulih' : ''}.json.gz`
  // Tulis ke berkas sementara lalu ganti nama: backup setengah jadi tidak pernah tampak sebagai backup sah.
  const tmp = join(dir, `${name}.tmp`)
  writeFileSync(tmp, gzipSync(JSON.stringify(file)))
  renameSync(tmp, join(dir, name))
  pruneBackups(dir)
  return infoFor(dir, name)
}

/** Backup otomatis harian: hanya bila belum ada backup hari ini. */
export async function backupIfDue(pool: pg.Pool, dir: string, now = new Date()): Promise<BackupInfo | null> {
  const today = stamp(now).slice(0, 8)
  if (listBackups(dir).some((b) => !b.beforeRestore && b.name.startsWith(`antrian-${today}`))) return null
  return createBackup(pool, dir, { now })
}

const CHECK_FIRST_MS = 60_000
const CHECK_EVERY_MS = 30 * 60_000

/**
 * Di PC server: pastikan ada backup setiap hari. Dicek tiap 30 menit sehingga tetap berjalan
 * walau server baru tersambung belakangan atau PC baru menyala siang hari.
 */
export function startBackupSchedule(
  get: () => { enabled: boolean; connected: boolean; pool: () => pg.Pool },
  dir: string
): () => void {
  const tick = (): void => {
    const s = get()
    if (!s.enabled || !s.connected) return
    backupIfDue(s.pool(), dir)
      .then((b) => b && console.log(`[backup] ${b.name} (${b.size} byte)`))
      .catch((err) => console.error('[backup] gagal:', (err as Error).message))
  }
  const first = setTimeout(tick, CHECK_FIRST_MS)
  const every = setInterval(tick, CHECK_EVERY_MS)
  return () => {
    clearTimeout(first)
    clearInterval(every)
  }
}

function readBackup(dir: string, name: string): BackupFile {
  if (!BACKUP_NAME.test(name)) throw new AdminError('Nama berkas backup tidak valid.')
  let file: BackupFile
  try {
    file = JSON.parse(gunzipSync(readFileSync(join(dir, name))).toString('utf8')) as BackupFile
  } catch {
    throw new AdminError('Berkas backup rusak atau tidak ditemukan.')
  }
  if (file.format !== FORMAT || !file.tables || TABLES.some((t) => !Array.isArray(file.tables[t]))) {
    throw new AdminError('Format berkas backup tidak dikenali.')
  }
  return file
}

/**
 * Pulihkan SEMUA data dari backup (menimpa data sekarang). Sebelumnya dibuat backup pengaman,
 * dan seluruh pemulihan satu transaksi: gagal di tengah jalan = data lama tetap utuh.
 */
export async function restoreBackup(pool: pg.Pool, dir: string, name: string): Promise<BackupInfo> {
  const file = readBackup(dir, name)
  const { rows: installed } = await pool.query<{ name: string }>('SELECT name FROM schema_migrations')
  const known = new Set(installed.map((r) => r.name))
  const newer = file.migrations.filter((m) => !known.has(m))
  if (newer.length) {
    throw new AdminError('Backup ini dibuat oleh versi aplikasi yang lebih baru. Perbarui aplikasi di PC server dulu.')
  }

  const safety = await createBackup(pool, dir, { beforeRestore: true })
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(`TRUNCATE ${[...TABLES].reverse().join(', ')} RESTART IDENTITY CASCADE`)
    for (const t of TABLES) {
      const rows = file.tables[t]
      if (rows.length === 0) continue
      await client.query(`INSERT INTO ${t} SELECT * FROM jsonb_populate_recordset(NULL::${t}, $1::jsonb)`, [JSON.stringify(rows)])
    }
    for (const t of SERIAL) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence('${t}', 'id'),
                       GREATEST((SELECT COALESCE(max(id), 0) FROM ${t}), 1),
                       (SELECT count(*) > 0 FROM ${t}))`
      )
    }
    await client.query('SELECT pg_notify($1, $2)', [SETTINGS_CHANNEL, JSON.stringify({ type: 'backup.restored' })])
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw new AdminError(`Pemulihan gagal, data lama tidak berubah: ${(err as Error).message}`)
  } finally {
    client.release()
  }
  return safety
}

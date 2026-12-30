// Akun petugas & sesi login di PC pemanggil. Sesi hanya di memori main process: menutup
// aplikasi = keluar. Akun yang dinonaktifkan langsung kehilangan akses pada aksi berikutnya.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type pg from 'pg'
import { SETTINGS_CHANNEL } from '@shared/branding'
import {
  USER_RULES,
  normalizeUsername,
  validateUser,
  type Operator,
  type OperatorStatus,
  type UserAdmin,
  type UserInput
} from '@shared/users'
import { AdminError } from './admin'
import { QueueError } from './queue/service'

/** Kesalahan login yang pesannya layak ditampilkan ke petugas (diperlakukan seperti QueueError). */
export class LoginError extends QueueError {}

function hashPassword(password: string): string {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('hex')}$${scryptSync(password, salt, 32).toString('hex')}`
}

function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split('$')
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false
  const expected = Buffer.from(hashHex, 'hex')
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length)
  return timingSafeEqual(expected, actual)
}

// --- Kelola akun (Admin) ----------------------------------------------------

export async function listUsers(pool: pg.Pool): Promise<UserAdmin[]> {
  const { rows } = await pool.query<UserAdmin>(
    `SELECT u.id, u.username, u.full_name AS "fullName", u.active,
            (SELECT count(*)::int FROM call_logs l WHERE l.user_id = u.id AND l.action IN ('call', 'recall')) AS "callCount"
       FROM users u
      WHERE u.role = 'OPERATOR'
      ORDER BY u.active DESC, u.full_name, u.id`
  )
  return rows
}

export async function saveUser(pool: pg.Pool, input: UserInput): Promise<UserAdmin[]> {
  const error = validateUser(input)
  if (error) throw new AdminError(error)
  const username = normalizeUsername(input.username)
  const fullName = input.fullName.trim()
  // Hash dibuat di luar transaksi: scrypt sengaja lambat.
  const hash = input.password ? hashPassword(input.password) : null

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    if (input.id === undefined) {
      await client.query(
        `INSERT INTO users (username, full_name, password_hash, role, active) VALUES ($1, $2, $3, 'OPERATOR', $4)`,
        [username, fullName, hash, input.active]
      )
    } else {
      const { rowCount } = await client.query(
        `UPDATE users SET username = $1, full_name = $2, active = $3,
                password_hash = COALESCE($4, password_hash)
          WHERE id = $5 AND role = 'OPERATOR'`,
        [username, fullName, input.active, hash, input.id]
      )
      if (rowCount === 0) throw new AdminError('Akun tidak ditemukan.')
    }
    await client.query('SELECT pg_notify($1, $2)', [SETTINGS_CHANNEL, JSON.stringify({ type: 'users.changed' })])
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    if ((err as { code?: string }).code === '23505') throw new AdminError(`Nama pengguna “${username}” sudah dipakai.`)
    throw err
  } finally {
    client.release()
  }
  return listUsers(pool)
}

// --- Login di PC pemanggil --------------------------------------------------

let session: Operator | null = null
const failures = new Map<string, { count: number; lockedUntil: number }>()

/** Hanya untuk tes. */
export function resetSession(): void {
  session = null
  failures.clear()
}

async function hasActiveOperators(pool: pg.Pool): Promise<boolean> {
  const { rows } = await pool.query(`SELECT 1 FROM users WHERE active AND role = 'OPERATOR' LIMIT 1`)
  return rows.length > 0
}

/** Status login PC ini. Sesi petugas yang sudah dinonaktifkan / dihapus otomatis berakhir. */
export async function operatorStatus(pool: pg.Pool): Promise<OperatorStatus> {
  if (session) {
    const { rows } = await pool.query(`SELECT 1 FROM users WHERE id = $1 AND active AND role = 'OPERATOR'`, [session.id])
    if (rows.length === 0) session = null
  }
  return { required: await hasActiveOperators(pool), operator: session }
}

/**
 * Siapa yang melakukan aksi pemanggil. Bila ada petugas aktif, wajib sudah masuk;
 * bila belum ada akun sama sekali, aksi tetap jalan tanpa nama (userId null).
 */
export async function requireOperator(pool: pg.Pool): Promise<number | null> {
  const status = await operatorStatus(pool)
  if (status.required && !status.operator) throw new LoginError('Silakan masuk dulu dengan nama pengguna & kata sandi.')
  return status.operator?.id ?? null
}

export async function login(pool: pg.Pool, rawUsername: string, password: string): Promise<Operator> {
  const username = normalizeUsername(String(rawUsername))
  const state = failures.get(username) ?? { count: 0, lockedUntil: 0 }
  const waitSec = Math.ceil((state.lockedUntil - Date.now()) / 1000)
  if (waitSec > 0) throw new LoginError(`Terlalu banyak salah. Coba lagi ${waitSec} detik lagi.`)

  const { rows } = await pool.query<{ id: number; username: string; fullName: string; hash: string }>(
    `SELECT id, username, full_name AS "fullName", password_hash AS hash
       FROM users WHERE username = $1 AND active AND role = 'OPERATOR'`,
    [username]
  )
  // Hash tetap dihitung bila akun tidak ada, supaya waktu respons tidak membocorkan nama pengguna.
  const ok = rows.length > 0 && verifyPassword(String(password), rows[0].hash)
  if (!ok) {
    if (rows.length === 0) scryptSync(String(password), 'x'.repeat(16), 32)
    state.count++
    if (state.count >= USER_RULES.maxFailures) {
      state.count = 0
      state.lockedUntil = Date.now() + USER_RULES.lockSeconds * 1000
    }
    failures.set(username, state)
    throw new LoginError('Nama pengguna atau kata sandi salah.')
  }
  failures.delete(username)
  session = { id: rows[0].id, username: rows[0].username, fullName: rows[0].fullName }
  return session
}

export function logout(): void {
  session = null
}

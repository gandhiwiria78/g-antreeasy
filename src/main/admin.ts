// Kelola layanan & loket (halaman Admin). Setiap perubahan dikabarkan ke semua PC lewat NOTIFY
// di kanal pengaturan, sehingga display, pemanggil, dan Setup langsung memuat ulang datanya.
import type pg from 'pg'
import {
  validateCounter,
  validateService,
  type CounterAdmin,
  type CounterInput,
  type ServiceAdmin,
  type ServiceInput
} from '@shared/admin'
import { SETTINGS_CHANNEL } from '@shared/branding'

/** Kesalahan yang pesannya layak ditampilkan ke admin. */
export class AdminError extends Error {}

async function withTx<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('SELECT pg_notify($1, $2)', [SETTINGS_CHANNEL, JSON.stringify({ type: 'services.changed' })])
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw err
  } finally {
    client.release()
  }
}

const isUniqueViolation = (err: unknown): boolean => (err as { code?: string }).code === '23505'

/** Semua layanan, termasuk yang nonaktif. */
export async function listServicesAdmin(pool: pg.Pool): Promise<ServiceAdmin[]> {
  const { rows } = await pool.query<ServiceAdmin>(
    `SELECT s.id, s.code, s.prefix, s.name, s.audio_key AS "audioKey", s.description,
            s.sort_order AS "sortOrder", s.active,
            (SELECT count(*)::int FROM counters c WHERE c.service_id = s.id AND c.active) AS "counterCount",
            (SELECT count(*)::int FROM tickets t WHERE t.service_id = s.id AND t.day = current_date) AS "ticketsToday"
       FROM services s
      ORDER BY s.sort_order, s.id`
  )
  return rows
}

/** Semua loket, termasuk yang nonaktif. */
export async function listCountersAdmin(pool: pg.Pool): Promise<CounterAdmin[]> {
  const { rows } = await pool.query<CounterAdmin>(
    `SELECT c.id, c.service_id AS "serviceId", c.number, c.name, c.description, c.active,
            s.name AS "serviceName", s.prefix,
            EXISTS (SELECT 1 FROM tickets t
                     WHERE t.counter_id = c.id AND t.day = current_date
                       AND t.status IN ('called', 'serving')) AS busy
       FROM counters c JOIN services s ON s.id = c.service_id
      ORDER BY s.sort_order, s.id, c.number`
  )
  return rows
}

export async function saveService(pool: pg.Pool, input: ServiceInput): Promise<ServiceAdmin[]> {
  const error = validateService(input)
  if (error) throw new AdminError(error)
  const values = [input.prefix, input.name.trim(), input.description.trim() || null, input.audioKey, input.active]

  try {
    await withTx(pool, async (c) => {
      if (input.id === undefined) {
        const code = await freeServiceCode(c, input.prefix)
        await c.query(
          `INSERT INTO services (prefix, name, description, audio_key, active, code, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, (SELECT COALESCE(max(sort_order), 0) + 1 FROM services))`,
          [...values, code]
        )
        return
      }

      const { rows } = await c.query<{ prefix: string; active: boolean }>(
        'SELECT prefix, active FROM services WHERE id = $1 FOR UPDATE',
        [input.id]
      )
      if (rows.length === 0) throw new AdminError('Layanan tidak ditemukan.')
      const current = rows[0]
      const { rows: today } = await c.query<{ total: number; open: number }>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status IN ('waiting', 'called', 'serving'))::int AS open
           FROM tickets WHERE service_id = $1 AND day = current_date`,
        [input.id]
      )
      if (current.prefix !== input.prefix && today[0].total > 0) {
        throw new AdminError('Prefix tidak bisa diubah karena hari ini sudah ada tiket layanan ini. Ubah besok pagi.')
      }
      if (current.active && !input.active && today[0].open > 0) {
        throw new AdminError('Masih ada antrean menunggu atau sedang dilayani di layanan ini. Selesaikan dulu.')
      }
      await c.query(
        `UPDATE services SET prefix = $1, name = $2, description = $3, audio_key = $4, active = $5 WHERE id = $6`,
        [...values, input.id]
      )
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw new AdminError(`Prefix ${input.prefix} sudah dipakai layanan lain.`)
    throw err
  }
  return listServicesAdmin(pool)
}

/** Kode internal layanan baru (tidak tampil ke anggota), mis. 'LAYANAN_D'. */
async function freeServiceCode(c: pg.PoolClient, prefix: string): Promise<string> {
  const base = `LAYANAN_${prefix}`
  const { rows } = await c.query<{ code: string }>('SELECT code FROM services WHERE code LIKE $1', [`${base}%`])
  const taken = new Set(rows.map((r) => r.code))
  let code = base
  for (let i = 2; taken.has(code); i++) code = `${base}_${i}`
  return code
}

/** Geser urutan tampil layanan satu langkah (-1 = naik, 1 = turun). */
export async function moveService(pool: pg.Pool, id: number, direction: -1 | 1): Promise<ServiceAdmin[]> {
  await withTx(pool, async (c) => {
    const { rows } = await c.query<{ id: number }>('SELECT id FROM services ORDER BY sort_order, id FOR UPDATE')
    const ids = rows.map((r) => r.id)
    const from = ids.indexOf(id)
    if (from === -1) throw new AdminError('Layanan tidak ditemukan.')
    const to = from + direction
    if (to < 0 || to >= ids.length) return
    ;[ids[from], ids[to]] = [ids[to], ids[from]]
    await c.query(
      `UPDATE services s SET sort_order = o.ord
         FROM unnest($1::int[]) WITH ORDINALITY AS o(id, ord)
        WHERE s.id = o.id`,
      [ids]
    )
  })
  return listServicesAdmin(pool)
}

export async function saveCounter(pool: pg.Pool, input: CounterInput): Promise<CounterAdmin[]> {
  const error = validateCounter(input)
  if (error) throw new AdminError(error)
  const values = [input.serviceId, input.number, input.name.trim(), input.description.trim() || null, input.active]

  try {
    await withTx(pool, async (c) => {
      const service = await c.query('SELECT 1 FROM services WHERE id = $1', [input.serviceId])
      if (service.rowCount === 0) throw new AdminError('Layanan tidak ditemukan.')

      if (input.id === undefined) {
        await c.query(
          `INSERT INTO counters (service_id, number, name, description, active) VALUES ($1, $2, $3, $4, $5)`,
          values
        )
        return
      }

      const { rows } = await c.query<{ serviceId: number; active: boolean }>(
        'SELECT service_id AS "serviceId", active FROM counters WHERE id = $1 FOR UPDATE',
        [input.id]
      )
      if (rows.length === 0) throw new AdminError('Loket tidak ditemukan.')
      const current = rows[0]
      if ((current.active && !input.active) || current.serviceId !== input.serviceId) {
        const busy = await c.query(
          `SELECT 1 FROM tickets WHERE counter_id = $1 AND day = current_date AND status IN ('called', 'serving')`,
          [input.id]
        )
        if (busy.rowCount) {
          throw new AdminError('Loket ini sedang memanggil / melayani tiket. Selesaikan tiketnya dulu.')
        }
      }
      await c.query(
        `UPDATE counters SET service_id = $1, number = $2, name = $3, description = $4, active = $5 WHERE id = $6`,
        [...values, input.id]
      )
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw new AdminError(`Nomor loket ${input.number} sudah dipakai di layanan ini.`)
    throw err
  }
  return listCountersAdmin(pool)
}

// Laporan antrean & reset antrean hari ini (halaman Admin).
import type pg from 'pg'
import { SETTINGS_CHANNEL } from '@shared/branding'
import {
  STATUS_LABELS,
  toCsv,
  validateRange,
  type CounterReportRow,
  type Report,
  type ReportRange,
  type ServiceReportRow
} from '@shared/report'
import { AdminError } from './admin'

function checked(range: ReportRange): ReportRange {
  const error = validateRange(range)
  if (error) throw new AdminError(error)
  return range
}

const round1 = (v: string | number | null): number | null => (v === null ? null : Math.round(Number(v) * 10) / 10)

// Lama layanan dihitung dari mulai dilayani; bila petugas tidak menekan "mulai layani", dari dipanggil.
const SERVICE_SECS = `EXTRACT(EPOCH FROM (t.finished_at - COALESCE(t.served_at, t.called_at)))`

export async function getReport(pool: pg.Pool, input: ReportRange): Promise<Report> {
  const range = checked(input)
  const [services, counters, operators] = await Promise.all([
    pool.query(
      `SELECT s.id AS "serviceId", s.prefix, s.name,
              count(t.id)::int AS total,
              count(*) FILTER (WHERE t.status = 'done')::int AS done,
              count(*) FILTER (WHERE t.status IN ('skipped', 'no_show'))::int AS missed,
              count(*) FILTER (WHERE t.status IN ('waiting', 'called', 'serving'))::int AS open,
              avg(EXTRACT(EPOCH FROM (t.called_at - t.created_at))) / 60 AS "avgWaitMin",
              avg(${SERVICE_SECS}) FILTER (WHERE t.status = 'done') / 60 AS "avgServiceMin"
         FROM services s
         LEFT JOIN tickets t ON t.service_id = s.id AND t.day BETWEEN $1 AND $2
        GROUP BY s.id
       HAVING s.active OR count(t.id) > 0
        ORDER BY s.sort_order, s.id`,
      [range.from, range.to]
    ),
    pool.query(
      `SELECT c.id AS "counterId", c.name, s.name AS "serviceName",
              count(t.id) FILTER (WHERE t.status = 'done')::int AS done,
              avg(${SERVICE_SECS}) FILTER (WHERE t.status = 'done') / 60 AS "avgServiceMin"
         FROM counters c
         JOIN services s ON s.id = c.service_id
         LEFT JOIN tickets t ON t.counter_id = c.id AND t.day BETWEEN $1 AND $2
        GROUP BY c.id, s.id
       HAVING c.active OR count(t.id) > 0
        ORDER BY s.sort_order, s.id, c.number`,
      [range.from, range.to]
    ),
    pool.query(
      `SELECT u.id AS "userId", u.full_name AS "fullName",
              count(t.id) FILTER (WHERE t.status = 'done')::int AS done,
              avg(${SERVICE_SECS}) FILTER (WHERE t.status = 'done') / 60 AS "avgServiceMin"
         FROM users u
         JOIN tickets t ON t.user_id = u.id AND t.day BETWEEN $1 AND $2
        GROUP BY u.id
        ORDER BY done DESC, u.full_name`,
      [range.from, range.to]
    )
  ])

  const serviceRows: ServiceReportRow[] = services.rows.map((r) => ({
    ...r,
    avgWaitMin: round1(r.avgWaitMin),
    avgServiceMin: round1(r.avgServiceMin)
  }))
  const counterRows: CounterReportRow[] = counters.rows.map((r) => ({ ...r, avgServiceMin: round1(r.avgServiceMin) }))
  const sum = (k: 'total' | 'done' | 'missed' | 'open'): number => serviceRows.reduce((a, r) => a + r[k], 0)
  return {
    range,
    services: serviceRows,
    counters: counterRows,
    operators: operators.rows.map((r) => ({ ...r, avgServiceMin: round1(r.avgServiceMin) })),
    totals: { total: sum('total'), done: sum('done'), missed: sum('missed'), open: sum('open') }
  }
}

/** Rincian tiket per baris dalam format CSV (Excel Indonesia). */
export async function exportTicketsCsv(pool: pg.Pool, input: ReportRange): Promise<string> {
  const range = checked(input)
  // Jam mengikuti zona waktu server database, sama seperti tanggal antrean.
  const iso = (col: string): string => `to_char(${col}, 'YYYY-MM-DD HH24:MI:SS')`
  const { rows } = await pool.query(
    `SELECT to_char(t.day, 'YYYY-MM-DD') AS day, t.code, s.name AS service, c.name AS counter, t.status,
            ${iso('t.created_at')} AS created, ${iso('t.called_at')} AS called,
            ${iso('t.served_at')} AS served, ${iso('t.finished_at')} AS finished,
            round((EXTRACT(EPOCH FROM (t.called_at - t.created_at)) / 60)::numeric, 1) AS wait,
            round((${SERVICE_SECS} / 60)::numeric, 1) AS service_min, u.full_name AS operator
       FROM tickets t
       JOIN services s ON s.id = t.service_id
       LEFT JOIN counters c ON c.id = t.counter_id
       LEFT JOIN users u ON u.id = t.user_id
      WHERE t.day BETWEEN $1 AND $2
      ORDER BY t.day, t.created_at, t.id`,
    [range.from, range.to]
  )
  return toCsv(
    rows.map((r) => [
      r.day,
      r.code,
      r.service,
      r.counter,
      STATUS_LABELS[r.status] ?? r.status,
      r.created,
      r.called,
      r.served,
      r.finished,
      r.wait === null ? null : Number(r.wait),
      r.service_min === null ? null : Number(r.service_min),
      r.operator
    ])
  )
}

/**
 * Reset antrean hari ini: seluruh tiket, riwayat panggilan, dan penomoran hari ini dihapus
 * sehingga nomor kembali mulai dari 1 dan layar tidak lagi menampilkan panggilan lama.
 * Mengembalikan jumlah tiket yang dihapus.
 */
export async function resetToday(pool: pg.Pool): Promise<number> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(
      `DELETE FROM call_logs WHERE ticket_id IN (SELECT id FROM tickets WHERE day = current_date)`
    )
    const { rowCount } = await client.query(`DELETE FROM tickets WHERE day = current_date`)
    await client.query(`DELETE FROM daily_counters WHERE day = current_date`)
    await client.query('SELECT pg_notify($1, $2)', [SETTINGS_CHANNEL, JSON.stringify({ type: 'queue.reset' })])
    await client.query('COMMIT')
    return rowCount ?? 0
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw err
  } finally {
    client.release()
  }
}

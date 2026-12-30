// Logika inti antrian. Setiap aksi = satu transaksi; event dikirim dengan pg_notify di dalam
// transaksi yang sama sehingga hanya terkirim bila commit berhasil.
// Fungsi menerima pool sebagai parameter agar bisa diuji langsung terhadap PostgreSQL.
import type pg from 'pg'
import { getBranding } from '../branding'
import {
  QUEUE_CHANNEL,
  formatTicketCode,
  type CounterInfo,
  type CounterQueueState,
  type QueueEvent,
  type QueueEventType,
  type QueueSnapshot,
  type RecentCall,
  type ServiceInfo,
  type ServiceQueueState,
  type Ticket,
  type TicketStatus
} from '@shared/queue'

/** Kesalahan yang pesannya layak ditampilkan ke operator. */
export class QueueError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'QueueError'
  }
}

/** Siapa yang melakukan aksi panggil. */
export interface CallerContext {
  counterId: number
  userId?: number | null
}

const ticketCols = (t = ''): string => `
  ${t}id, ${t}service_id AS "serviceId", ${t}day, ${t}number, ${t}code, ${t}status,
  ${t}counter_id AS "counterId", ${t}user_id AS "userId", ${t}created_at AS "createdAt",
  ${t}called_at AS "calledAt", ${t}served_at AS "servedAt", ${t}finished_at AS "finishedAt"`

const serviceCols = (s = ''): string =>
  `${s}id, ${s}code, ${s}prefix, ${s}name, ${s}audio_key AS "audioKey", ${s}description`

// Waktu transaksi dalam UTC ISO, sama untuk semua PC (jam server, bukan jam masing-masing PC).
const NOW_ISO = `to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`

const ACTIVE: TicketStatus[] = ['called', 'serving']

async function withTx<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw err
  } finally {
    client.release()
  }
}

async function emit(c: pg.PoolClient, event: QueueEvent): Promise<QueueEvent> {
  await c.query('SELECT pg_notify($1, $2)', [QUEUE_CHANNEL, JSON.stringify(event)])
  return event
}

async function log(
  c: pg.PoolClient,
  ticketId: number,
  ctx: CallerContext,
  action: 'call' | 'recall' | 'serve' | 'finish' | 'skip' | 'no_show'
): Promise<void> {
  await c.query(
    'INSERT INTO call_logs (ticket_id, counter_id, user_id, action) VALUES ($1, $2, $3, $4)',
    [ticketId, ctx.counterId, ctx.userId ?? null, action]
  )
}

interface LockedCounter {
  counter: CounterInfo
  service: ServiceInfo
  at: string
}

/**
 * Kunci baris loket: aksi-aksi di loket yang sama (mis. tombol diklik dua kali) dijalankan
 * berurutan, sementara loket lain tetap bisa jalan paralel.
 */
async function lockCounter(c: pg.PoolClient, counterId: number): Promise<LockedCounter> {
  const { rows } = await c.query(
    `SELECT c.number AS "counterNumber", c.name AS "counterName", c.description AS "counterDescription",
            s.id AS "serviceId", s.code, s.prefix, s.name AS "serviceName", s.audio_key AS "audioKey",
            s.description AS "serviceDescription", ${NOW_ISO} AS at
       FROM counters c JOIN services s ON s.id = c.service_id
      WHERE c.id = $1 AND c.active AND s.active
        FOR UPDATE OF c`,
    [counterId]
  )
  if (rows.length === 0) throw new QueueError('Loket tidak ditemukan atau nonaktif.')
  const r = rows[0]
  return {
    counter: {
      id: counterId,
      serviceId: r.serviceId,
      number: r.counterNumber,
      name: r.counterName,
      description: r.counterDescription
    },
    service: {
      id: r.serviceId,
      code: r.code,
      prefix: r.prefix,
      name: r.serviceName,
      audioKey: r.audioKey,
      description: r.serviceDescription
    },
    at: r.at
  }
}

async function activeTicket(c: pg.PoolClient, counterId: number): Promise<Ticket | null> {
  const { rows } = await c.query<Ticket>(
    `SELECT ${ticketCols()} FROM tickets
      WHERE counter_id = $1 AND day = current_date AND status = ANY($2)
        FOR UPDATE`,
    [counterId, ACTIVE]
  )
  return rows[0] ?? null
}

/** Tutup tiket aktif loket (bila ada) sebelum memanggil tiket lain. */
async function finishActive(c: pg.PoolClient, ctx: CallerContext, locked: LockedCounter): Promise<void> {
  const current = await activeTicket(c, ctx.counterId)
  if (!current) return
  const { rows } = await c.query<Ticket>(
    `UPDATE tickets SET status = 'done', finished_at = now()
      WHERE id = $1 RETURNING ${ticketCols()}`,
    [current.id]
  )
  await log(c, current.id, ctx, 'finish')
  await emit(c, { type: 'ticket.finished', ticket: rows[0], service: locked.service, counter: locked.counter, at: locked.at })
}

async function markCalled(
  c: pg.PoolClient,
  ctx: CallerContext,
  locked: LockedCounter,
  ticketId: number
): Promise<QueueEvent> {
  const { rows } = await c.query<Ticket>(
    `UPDATE tickets
        SET status = 'called', counter_id = $2, user_id = $3, called_at = now(),
            served_at = NULL, finished_at = NULL
      WHERE id = $1 RETURNING ${ticketCols()}`,
    [ticketId, ctx.counterId, ctx.userId ?? null]
  )
  await log(c, ticketId, ctx, 'call')
  return emit(c, { type: 'ticket.called', ticket: rows[0], service: locked.service, counter: locked.counter, at: locked.at })
}

// ---------------------------------------------------------------------------
// Aksi
// ---------------------------------------------------------------------------

/** Ambil nomor antrian baru (tombol di PC depan). Nomor direset tiap hari per layanan. */
export async function takeTicket(pool: pg.Pool, serviceId: number): Promise<QueueEvent> {
  return withTx(pool, async (c) => {
    const { rows: svc } = await c.query<ServiceInfo & { at: string }>(
      `SELECT ${serviceCols()}, ${NOW_ISO} AS at FROM services WHERE id = $1 AND active`,
      [serviceId]
    )
    if (svc.length === 0) throw new QueueError('Layanan tidak ditemukan atau nonaktif.')
    const { at, ...service } = svc[0]

    const { rows: counter } = await c.query<{ lastNumber: number }>(
      `INSERT INTO daily_counters (service_id, day, last_number) VALUES ($1, current_date, 1)
       ON CONFLICT (service_id, day) DO UPDATE SET last_number = daily_counters.last_number + 1
       RETURNING last_number AS "lastNumber"`,
      [serviceId]
    )
    const number = counter[0].lastNumber
    const { rows } = await c.query<Ticket>(
      `INSERT INTO tickets (service_id, day, number, code)
       VALUES ($1, current_date, $2, $3) RETURNING ${ticketCols()}`,
      [serviceId, number, formatTicketCode(service.prefix, number)]
    )
    return emit(c, { type: 'ticket.created', ticket: rows[0], service, counter: null, at })
  })
}

/**
 * Panggil antrian berikutnya untuk layanan loket ini. Tiket yang sedang aktif di loket
 * otomatis diselesaikan. Mengembalikan null bila antrian kosong.
 */
export async function callNext(pool: pg.Pool, ctx: CallerContext): Promise<QueueEvent | null> {
  return withTx(pool, async (c) => {
    const locked = await lockCounter(c, ctx.counterId)
    await finishActive(c, ctx, locked)
    // FOR UPDATE: dua loket yang memanggil bersamaan tidak akan mendapat tiket yang sama.
    // SKIP LOCKED: loket kedua langsung ambil tiket berikutnya, tidak menunggu loket pertama.
    const { rows } = await c.query<{ id: number }>(
      `SELECT id FROM tickets
        WHERE service_id = $1 AND day = current_date AND status = 'waiting'
        ORDER BY number
        FOR UPDATE SKIP LOCKED
        LIMIT 1`,
      [locked.counter.serviceId]
    )
    if (rows.length === 0) return null
    return markCalled(c, ctx, locked, rows[0].id)
  })
}

/** Panggil tiket tertentu (mis. yang tadi dilewati) di layanan yang sama, hari ini. */
export async function callTicket(pool: pg.Pool, ctx: CallerContext, ticketId: number): Promise<QueueEvent> {
  return withTx(pool, async (c) => {
    const locked = await lockCounter(c, ctx.counterId)
    const { rows } = await c.query<Ticket>(
      `SELECT ${ticketCols()} FROM tickets WHERE id = $1 FOR UPDATE`,
      [ticketId]
    )
    const ticket = rows[0]
    const { rows: today } = await c.query<{ day: string }>('SELECT current_date AS day')
    if (!ticket || ticket.day !== today[0].day) throw new QueueError('Tiket tidak ditemukan untuk hari ini.')
    if (ticket.serviceId !== locked.counter.serviceId) {
      throw new QueueError(`Tiket ${ticket.code} bukan untuk layanan ${locked.service.name}.`)
    }
    if (ticket.status !== 'waiting' && ticket.status !== 'skipped') {
      throw new QueueError(`Tiket ${ticket.code} sedang/sudah dilayani.`)
    }
    await finishActive(c, ctx, locked)
    return markCalled(c, ctx, locked, ticket.id)
  })
}

interface Transition {
  from: TicketStatus[]
  to: TicketStatus
  timestamp?: 'served_at' | 'finished_at'
  action: 'recall' | 'serve' | 'finish' | 'skip'
  event: QueueEventType
}

async function transitionActive(pool: pg.Pool, ctx: CallerContext, tr: Transition): Promise<QueueEvent> {
  return withTx(pool, async (c) => {
    const locked = await lockCounter(c, ctx.counterId)
    const current = await activeTicket(c, ctx.counterId)
    if (!current) throw new QueueError('Belum ada nomor yang dipanggil di loket ini.')
    if (!tr.from.includes(current.status)) {
      throw new QueueError(`Tiket ${current.code} berstatus "${current.status}", aksi ini tidak bisa dilakukan.`)
    }
    let ticket = current
    if (tr.to !== current.status) {
      const set = tr.timestamp ? `, ${tr.timestamp} = now()` : ''
      const { rows } = await c.query<Ticket>(
        `UPDATE tickets SET status = $2${set} WHERE id = $1 RETURNING ${ticketCols()}`,
        [current.id, tr.to]
      )
      ticket = rows[0]
    }
    await log(c, current.id, ctx, tr.action)
    return emit(c, { type: tr.event, ticket, service: locked.service, counter: locked.counter, at: locked.at })
  })
}

/** Panggil ulang nomor yang sedang aktif (suara diputar lagi di display). */
export const recall = (pool: pg.Pool, ctx: CallerContext): Promise<QueueEvent> =>
  transitionActive(pool, ctx, { from: ['called', 'serving'], to: 'called', action: 'recall', event: 'ticket.recalled' })

/** Anggota sudah datang ke loket; mulai hitung waktu layanan. */
export const startServing = (pool: pg.Pool, ctx: CallerContext): Promise<QueueEvent> =>
  transitionActive(pool, ctx, {
    from: ['called'], to: 'serving', timestamp: 'served_at', action: 'serve', event: 'ticket.serving'
  })

export const finish = (pool: pg.Pool, ctx: CallerContext): Promise<QueueEvent> =>
  transitionActive(pool, ctx, {
    from: ['called', 'serving'], to: 'done', timestamp: 'finished_at', action: 'finish', event: 'ticket.finished'
  })

/** Anggota tidak datang; tiket bisa dipanggil lagi nanti lewat callTicket. */
export const skip = (pool: pg.Pool, ctx: CallerContext): Promise<QueueEvent> =>
  transitionActive(pool, ctx, {
    from: ['called', 'serving'], to: 'skipped', timestamp: 'finished_at', action: 'skip', event: 'ticket.skipped'
  })

// ---------------------------------------------------------------------------
// Baca
// ---------------------------------------------------------------------------

export async function listServices(pool: pg.Pool): Promise<ServiceInfo[]> {
  const { rows } = await pool.query<ServiceInfo>(
    `SELECT ${serviceCols()} FROM services WHERE active ORDER BY sort_order, id`
  )
  return rows
}

/** Tiket yang dilewati hari ini untuk layanan loket ini (untuk dipanggil ulang). */
export async function listSkipped(pool: pg.Pool, counterId: number): Promise<Ticket[]> {
  const { rows } = await pool.query<Ticket>(
    `SELECT ${ticketCols('t.')} FROM tickets t
       JOIN counters c ON c.service_id = t.service_id
      WHERE c.id = $1 AND t.day = current_date AND t.status = 'skipped'
      ORDER BY t.number`,
    [counterId]
  )
  return rows
}

export async function getSnapshot(pool: pg.Pool, recentLimit = 12): Promise<QueueSnapshot> {
  const [day, branding, services, counters, active, recent] = await Promise.all([
    pool.query<{ day: string }>('SELECT current_date AS day'),
    getBranding(pool),
    pool.query<Omit<ServiceQueueState, 'nextCode'>>(
      `SELECT ${serviceCols('s.')},
              COALESCE(dc.last_number, 0) AS "lastNumber",
              (SELECT count(*) FROM tickets t
                WHERE t.service_id = s.id AND t.day = current_date AND t.status = 'waiting') AS waiting,
              (SELECT t.code FROM tickets t
                WHERE t.service_id = s.id AND t.day = current_date AND t.status = 'waiting'
                ORDER BY t.number LIMIT 1) AS "nextWaitingCode",
              (SELECT count(*) FROM tickets t
                WHERE t.service_id = s.id AND t.day = current_date AND t.status = 'done') AS "doneToday"
         FROM services s
         LEFT JOIN daily_counters dc ON dc.service_id = s.id AND dc.day = current_date
        WHERE s.active
        ORDER BY s.sort_order, s.id`
    ),
    pool.query<Omit<CounterQueueState, 'active'>>(
      `SELECT c.id, c.service_id AS "serviceId", c.number, c.name, c.description,
              s.name AS "serviceName"
         FROM counters c JOIN services s ON s.id = c.service_id
        WHERE c.active AND s.active
        ORDER BY s.sort_order, c.number`
    ),
    pool.query<Ticket>(
      `SELECT ${ticketCols()} FROM tickets WHERE day = current_date AND status = ANY($1)`,
      [ACTIVE]
    ),
    // Panggilan terakhir per tiket (panggil ulang ikut menaikkan tiket ke urutan teratas).
    pool.query<RecentCall>(
      `SELECT * FROM (
         SELECT DISTINCT ON (cl.ticket_id)
                cl.id AS "logId", t.id AS "ticketId", t.code, s.prefix, t.status,
                s.name AS "serviceName", s.audio_key AS "audioKey",
                c.id AS "counterId", c.name AS "counterName", c.description AS "counterDescription",
                cl.created_at AS "calledAt",
                (SELECT count(*) FROM call_logs x
                  WHERE x.ticket_id = t.id AND x.action IN ('call', 'recall')) AS "callCount"
           FROM call_logs cl
           JOIN tickets t ON t.id = cl.ticket_id
           JOIN counters c ON c.id = cl.counter_id
           JOIN services s ON s.id = t.service_id
          WHERE cl.action IN ('call', 'recall') AND t.day = current_date
          ORDER BY cl.ticket_id, cl.id DESC
       ) latest
       ORDER BY "logId" DESC
       LIMIT $1`,
      [recentLimit]
    )
  ])

  const activeByCounter = new Map(active.rows.map((t) => [t.counterId, t]))
  return {
    day: day.rows[0].day,
    branding,
    services: services.rows.map((s) => ({ ...s, nextCode: formatTicketCode(s.prefix, s.lastNumber + 1) })),
    counters: counters.rows.map((c) => ({ ...c, active: activeByCounter.get(c.id) ?? null })),
    recentCalls: recent.rows
  }
}

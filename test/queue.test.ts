import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { QueueEvent, Ticket } from '@shared/queue'
import * as queue from '../src/main/queue/service'
import { createTestDb, type TestDb } from './helpers'

let db: TestDb
beforeEach(async () => {
  db = await createTestDb()
})
afterEach(async () => {
  await db.close()
})

const take = (serviceId: number): Promise<QueueEvent> => queue.takeTicket(db.pool, serviceId)
const at = (counterId: number): queue.CallerContext => ({ counterId })

async function ticket(id: number): Promise<Ticket> {
  const { rows } = await db.pool.query(
    `SELECT id, code, status, counter_id AS "counterId", called_at AS "calledAt",
            served_at AS "servedAt", finished_at AS "finishedAt"
       FROM tickets WHERE id = $1`,
    [id]
  )
  return rows[0]
}

describe('ambil nomor', () => {
  it('berurutan per layanan dengan format kode prefix + 3 digit', async () => {
    const a = [await take(db.ids.setor), await take(db.ids.setor), await take(db.ids.setor)]
    const b = await take(db.ids.kredit)

    expect(a.map((e) => e.ticket.code)).toEqual(['A001', 'A002', 'A003'])
    expect(b.ticket.code).toBe('B001')
    expect(a[0]).toMatchObject({
      type: 'ticket.created',
      counter: null,
      service: { code: 'SETOR', prefix: 'A', audioKey: 'kasir' },
      ticket: { status: 'waiting', number: 1 }
    })
    expect(a[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    expect(a[0].ticket.createdAt).toMatch(/Z$/)
  })

  it('100 klik bersamaan menghasilkan nomor unik tanpa celah', async () => {
    const events = await Promise.all(Array.from({ length: 100 }, () => take(db.ids.setor)))
    const numbers = events.map((e) => e.ticket.number).sort((x, y) => x - y)
    expect(numbers).toEqual(Array.from({ length: 100 }, (_, i) => i + 1))
    expect(new Set(events.map((e) => e.ticket.code)).size).toBe(100)
  })

  it('nomor direset per hari dan tiket kemarin tidak ikut dipanggil', async () => {
    await db.pool.query(
      `INSERT INTO daily_counters (service_id, day, last_number) VALUES ($1, current_date - 1, 57)`,
      [db.ids.setor]
    )
    await db.pool.query(
      `INSERT INTO tickets (service_id, day, number, code) VALUES ($1, current_date - 1, 57, 'A057')`,
      [db.ids.setor]
    )
    const today = await take(db.ids.setor)
    expect(today.ticket.code).toBe('A001')

    const called = await queue.callNext(db.pool, at(db.ids.kasir1))
    expect(called?.ticket.code).toBe('A001')
    expect(await queue.callNext(db.pool, at(db.ids.kasir1))).toBeNull()
  })

  it('nomor di atas 999 tidak terpotong', async () => {
    await db.pool.query(
      `INSERT INTO daily_counters (service_id, day, last_number) VALUES ($1, current_date, 999)`,
      [db.ids.setor]
    )
    expect((await take(db.ids.setor)).ticket.code).toBe('A1000')
  })

  it('layanan nonaktif ditolak tanpa menaikkan nomor', async () => {
    await db.pool.query('UPDATE services SET active = false WHERE id = $1', [db.ids.kredit])
    await expect(take(db.ids.kredit)).rejects.toThrow(queue.QueueError)
    const { rowCount } = await db.pool.query('SELECT 1 FROM daily_counters WHERE service_id = $1', [db.ids.kredit])
    expect(rowCount).toBe(0)
  })
})

describe('panggil', () => {
  it('memanggil urut (FIFO) dan menyelesaikan tiket sebelumnya otomatis', async () => {
    const [t1, t2] = [await take(db.ids.setor), await take(db.ids.setor)]

    const c1 = await queue.callNext(db.pool, at(db.ids.kasir1))
    expect(c1).toMatchObject({
      type: 'ticket.called',
      ticket: { id: t1.ticket.id, status: 'called', counterId: db.ids.kasir1 },
      counter: { id: db.ids.kasir1, name: 'Kasir 1', number: 1 },
      service: { audioKey: 'kasir' }
    })
    const c2 = await queue.callNext(db.pool, at(db.ids.kasir1))
    expect(c2?.ticket.id).toBe(t2.ticket.id)
    expect(await ticket(t1.ticket.id)).toMatchObject({ status: 'done' })
    expect((await ticket(t1.ticket.id)).finishedAt).not.toBeNull()
  })

  it('antrian kosong → null, tiket aktif tetap diselesaikan', async () => {
    const t1 = await take(db.ids.setor)
    await queue.callNext(db.pool, at(db.ids.kasir1))
    expect(await queue.callNext(db.pool, at(db.ids.kasir1))).toBeNull()
    expect((await ticket(t1.ticket.id)).status).toBe('done')
  })

  it('loket Kredit hanya memanggil antrian Kredit', async () => {
    await take(db.ids.setor)
    const b = await take(db.ids.kredit)
    const called = await queue.callNext(db.pool, at(db.ids.kredit1))
    expect(called?.ticket.id).toBe(b.ticket.id)
    expect(called?.service.audioKey).toBe('customer-service')
  })

  it('loket CS hanya memanggil antrian Customer Service (C)', async () => {
    await take(db.ids.kredit)
    const c = await take(db.ids.cs)
    expect(c.ticket.code).toBe('C001')
    const called = await queue.callNext(db.pool, at(db.ids.cs1))
    expect(called?.ticket.id).toBe(c.ticket.id)
    expect(called).toMatchObject({ counter: { name: 'CS 1' }, service: { audioKey: 'cs' } })
  })

  it('dua kasir memanggil bersamaan tidak pernah mendapat tiket yang sama', async () => {
    const total = 40
    for (let i = 0; i < total; i++) await take(db.ids.setor)

    // 20 panggilan dari tiap kasir, semua dilepas sekaligus.
    const calls = Array.from({ length: total }, (_, i) =>
      queue.callNext(db.pool, at(i % 2 ? db.ids.kasir2 : db.ids.kasir1))
    )
    const results = await Promise.all(calls)
    const ids = results.map((r) => r!.ticket.id)
    expect(new Set(ids).size).toBe(total)

    const { rows } = await db.pool.query(
      `SELECT ticket_id, count(*) AS n FROM call_logs WHERE action = 'call' GROUP BY ticket_id`
    )
    expect(rows).toHaveLength(total)
    expect(rows.every((r) => r.n === 1)).toBe(true)

    // Tiap loket hanya punya satu tiket aktif di akhir.
    const { rows: active } = await db.pool.query(
      `SELECT counter_id, count(*) AS n FROM tickets WHERE status IN ('called','serving') GROUP BY counter_id`
    )
    expect(active.map((r) => r.n)).toEqual([1, 1])
  })

  it('klik ganda di loket yang sama diproses berurutan', async () => {
    for (let i = 0; i < 3; i++) await take(db.ids.setor)
    const [x, y] = await Promise.all([
      queue.callNext(db.pool, at(db.ids.kasir1)),
      queue.callNext(db.pool, at(db.ids.kasir1))
    ])
    expect(new Set([x!.ticket.code, y!.ticket.code])).toEqual(new Set(['A001', 'A002']))
    const snap = await queue.getSnapshot(db.pool)
    expect(snap.counters.find((c) => c.id === db.ids.kasir1)?.active?.code).toBe('A002')
  })

  it('panggil ulang, mulai layani, selesai', async () => {
    const t = await take(db.ids.setor)
    await expect(queue.recall(db.pool, at(db.ids.kasir1))).rejects.toThrow('Belum ada nomor')

    await queue.callNext(db.pool, at(db.ids.kasir1))
    const r = await queue.recall(db.pool, at(db.ids.kasir1))
    expect(r).toMatchObject({ type: 'ticket.recalled', ticket: { id: t.ticket.id, status: 'called' } })

    const s = await queue.startServing(db.pool, at(db.ids.kasir1))
    expect(s.ticket.status).toBe('serving')
    expect(s.ticket.servedAt).not.toBeNull()
    await expect(queue.startServing(db.pool, at(db.ids.kasir1))).rejects.toThrow('tidak bisa dilakukan')

    const f = await queue.finish(db.pool, at(db.ids.kasir1))
    expect(f).toMatchObject({ type: 'ticket.finished', ticket: { status: 'done' } })
    await expect(queue.finish(db.pool, at(db.ids.kasir1))).rejects.toThrow('Belum ada nomor')

    const { rows } = await db.pool.query('SELECT action FROM call_logs ORDER BY id')
    expect(rows.map((r) => r.action)).toEqual(['call', 'recall', 'serve', 'finish'])
  })

  it('lewati lalu panggil lagi tiket yang dilewati', async () => {
    const a1 = await take(db.ids.setor)
    const a2 = await take(db.ids.setor)
    const b1 = await take(db.ids.kredit)

    await queue.callNext(db.pool, at(db.ids.kasir1))
    const s = await queue.skip(db.pool, at(db.ids.kasir1))
    expect(s).toMatchObject({ type: 'ticket.skipped', ticket: { id: a1.ticket.id, status: 'skipped' } })
    expect((await queue.listSkipped(db.pool, db.ids.kasir1)).map((t) => t.code)).toEqual(['A001'])

    await queue.callNext(db.pool, at(db.ids.kasir1)) // A002
    const again = await queue.callTicket(db.pool, at(db.ids.kasir1), a1.ticket.id)
    expect(again.ticket).toMatchObject({ id: a1.ticket.id, status: 'called', finishedAt: null })
    expect((await ticket(a2.ticket.id)).status).toBe('done')
    expect(await queue.listSkipped(db.pool, db.ids.kasir1)).toEqual([])

    await expect(queue.callTicket(db.pool, at(db.ids.kasir1), b1.ticket.id)).rejects.toThrow('bukan untuk layanan')
    await expect(queue.callTicket(db.pool, at(db.ids.kasir1), a2.ticket.id)).rejects.toThrow('sudah dilayani')
    await expect(queue.callTicket(db.pool, at(db.ids.kasir1), 999_999)).rejects.toThrow('tidak ditemukan')
  })

  it('loket nonaktif ditolak', async () => {
    await db.pool.query('UPDATE counters SET active = false WHERE id = $1', [db.ids.kasir2])
    await expect(queue.callNext(db.pool, at(db.ids.kasir2))).rejects.toThrow('Loket tidak ditemukan')
  })
})

describe('snapshot', () => {
  it('berisi jumlah menunggu, nomor berikutnya, tiket aktif per loket, dan riwayat panggilan', async () => {
    for (let i = 0; i < 4; i++) await take(db.ids.setor)
    await take(db.ids.kredit)
    await queue.callNext(db.pool, at(db.ids.kasir1)) // A001
    await queue.callNext(db.pool, at(db.ids.kasir2)) // A002
    await queue.callNext(db.pool, at(db.ids.kredit1)) // B001

    const snap = await queue.getSnapshot(db.pool)
    expect(snap.day).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(snap.services).toEqual([
      expect.objectContaining({ code: 'SETOR', waiting: 2, lastNumber: 4, nextCode: 'A005', nextWaitingCode: 'A003', doneToday: 0 }),
      expect.objectContaining({ code: 'KREDIT', waiting: 0, lastNumber: 1, nextCode: 'B002', nextWaitingCode: null }),
      expect.objectContaining({ code: 'CS', name: 'Customer Service', waiting: 0, lastNumber: 0, nextCode: 'C001' })
    ])
    const active = Object.fromEntries(snap.counters.map((c) => [c.name, c.active?.code ?? null]))
    expect(active).toEqual({ 'Kasir 1': 'A001', 'Kasir 2': 'A002', 'Kredit 1': 'B001', 'CS 1': null })
    expect(snap.recentCalls.map((r) => r.code)).toEqual(['B001', 'A002', 'A001'])
    expect(snap.branding).toEqual({
      orgName: 'Credit Union',
      orgSubtitle: 'Kantor Pelayanan Anggota',
      runningText: expect.stringContaining('Selamat datang'),
      logoVersion: null
    })
  })

  it('panggil ulang menaikkan tiket ke urutan teratas dan menghitung panggilan', async () => {
    await take(db.ids.setor)
    await take(db.ids.kredit)
    await queue.callNext(db.pool, at(db.ids.kasir1)) // A001
    await queue.callNext(db.pool, at(db.ids.kredit1)) // B001
    await queue.recall(db.pool, at(db.ids.kasir1)) // A001 lagi

    const [top, second] = (await queue.getSnapshot(db.pool)).recentCalls
    expect(top).toMatchObject({
      code: 'A001',
      prefix: 'A',
      status: 'called',
      callCount: 2,
      counterName: 'Kasir 1',
      audioKey: 'kasir'
    })
    expect(second).toMatchObject({ code: 'B001', callCount: 1, counterName: 'Kredit 1' })
    expect(top.logId).toBeGreaterThan(second.logId)

    await queue.finish(db.pool, at(db.ids.kasir1))
    const setor = (await queue.getSnapshot(db.pool)).services.find((s) => s.code === 'SETOR')
    expect(setor?.doneToday).toBe(1)
  })

  it('hari baru tanpa tiket: nextCode mulai dari 001', async () => {
    const snap = await queue.getSnapshot(db.pool)
    expect(snap.services.map((s) => s.nextCode)).toEqual(['A001', 'B001', 'C001'])
    expect(snap.counters.every((c) => c.active === null)).toBe(true)
  })
})

describe('event NOTIFY', () => {
  it('terkirim setelah commit dan tidak terkirim bila transaksi gagal', async () => {
    const listener = await db.client()
    const received: QueueEvent[] = []
    listener.on('notification', (n) => received.push(JSON.parse(n.payload!)))
    await listener.query('LISTEN queue_events')

    await take(db.ids.setor)
    await queue.callNext(db.pool, at(db.ids.kasir1))
    await queue.callNext(db.pool, at(db.ids.kasir1)) // selesai A001, antrian kosong
    await expect(queue.recall(db.pool, at(db.ids.kasir1))).rejects.toThrow()
    await expect(take(999)).rejects.toThrow()

    await expect.poll(() => received.length).toBe(3)
    expect(received.map((e) => `${e.type}:${e.ticket.code}`)).toEqual([
      'ticket.created:A001',
      'ticket.called:A001',
      'ticket.finished:A001'
    ])
    expect(received[1]).toMatchObject({ counter: { name: 'Kasir 1' }, service: { audioKey: 'kasir' } })
  })
})

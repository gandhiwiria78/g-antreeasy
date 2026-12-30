import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as queue from '../src/main/queue/service'
import { createTestDb, type TestDb } from './helpers'

let db: TestDb
beforeEach(async () => {
  db = await createTestDb()
})
afterEach(async () => {
  await db.close()
})

const at = (counterId: number) => ({ counterId })

describe('beban: satu hari kerja', () => {
  it('300 klik ambil nomor bersamaan di tiga layanan: nomor unik per layanan tanpa celah', async () => {
    const services = [db.ids.setor, db.ids.kredit, db.ids.cs]
    const events = await Promise.all(Array.from({ length: 300 }, (_, i) => queue.takeTicket(db.pool, services[i % 3])))
    for (const prefix of ['A', 'B', 'C']) {
      const numbers = events.filter((e) => e.service.prefix === prefix).map((e) => e.ticket.number).sort((x, y) => x - y)
      expect(numbers).toEqual(Array.from({ length: 100 }, (_, i) => i + 1))
    }
  })

  it('anggota mengambil nomor sambil semua loket memanggil & menyelesaikan: tiap tiket dilayani sekali', async () => {
    const perService = 40
    const counters = [
      { id: db.ids.kasir1, service: db.ids.setor },
      { id: db.ids.kasir2, service: db.ids.setor },
      { id: db.ids.kredit1, service: db.ids.kredit },
      { id: db.ids.cs1, service: db.ids.cs }
    ]
    const served: string[] = []
    let taken = 0
    const totalTickets = perService * 3

    // Loket bekerja terus sampai semua tiket habis; pengambilan nomor berjalan bersamaan dengannya.
    const worker = async (counterId: number): Promise<void> => {
      let idle = 0
      while (served.length < totalTickets && idle < 200) {
        const called = await queue.callNext(db.pool, at(counterId))
        if (!called) {
          idle++
          await new Promise((r) => setTimeout(r, 5))
          continue
        }
        idle = 0
        served.push(called.ticket.code)
        if (served.length % 3 === 0) await queue.recall(db.pool, at(counterId)) // sesekali panggil ulang
        await queue.startServing(db.pool, at(counterId))
        await queue.finish(db.pool, at(counterId))
      }
    }
    const taker = async (): Promise<void> => {
      for (let i = 0; i < totalTickets; i++) {
        await queue.takeTicket(db.pool, [db.ids.setor, db.ids.kredit, db.ids.cs][i % 3])
        taken++
      }
    }
    await Promise.all([taker(), ...counters.map((c) => worker(c.id))])

    expect(taken).toBe(totalTickets)
    expect(served).toHaveLength(totalTickets)
    expect(new Set(served).size).toBe(totalTickets) // tidak ada tiket dipanggil dua kali sebagai panggilan baru
    const { rows } = await db.pool.query(`SELECT status, count(*)::int AS n FROM tickets GROUP BY status`)
    expect(rows).toEqual([{ status: 'done', n: totalTickets }])

    // Loket hanya melayani layanannya sendiri.
    const wrong = await db.pool.query(
      `SELECT 1 FROM tickets t JOIN counters c ON c.id = t.counter_id WHERE c.service_id <> t.service_id`
    )
    expect(wrong.rowCount).toBe(0)
    // Tidak ada loket yang tertinggal dengan tiket aktif.
    const active = await db.pool.query(`SELECT 1 FROM tickets WHERE status IN ('called', 'serving')`)
    expect(active.rowCount).toBe(0)
  }, 60_000)
})

describe('gangguan: koneksi database diputus paksa (server restart / LAN dicabut)', () => {
  it('pool pulih sendiri dan tidak ada data setengah jadi', async () => {
    await queue.takeTicket(db.pool, db.ids.setor)
    await queue.callNext(db.pool, at(db.ids.kasir1))

    // Putuskan semua koneksi aplikasi, seperti server dimatikan paksa.
    const admin = await db.client()
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()`
    )
    await new Promise((r) => setTimeout(r, 200))

    // Satu-dua permintaan boleh gagal selagi koneksi mati; setelah itu harus normal lagi.
    let ok = false
    for (let i = 0; i < 5 && !ok; i++) {
      try {
        await queue.finish(db.pool, at(db.ids.kasir1))
        ok = true
      } catch {
        await new Promise((r) => setTimeout(r, 100))
      }
    }
    expect(ok).toBe(true)
    expect((await queue.takeTicket(db.pool, db.ids.setor)).ticket.code).toBe('A002')
    const { rows } = await db.pool.query(`SELECT code, status FROM tickets ORDER BY id`)
    expect(rows).toEqual([
      { code: 'A001', status: 'done' },
      { code: 'A002', status: 'waiting' }
    ])
  })

  it('koneksi putus di tengah transaksi: tiket tetap utuh dan loket tidak terkunci', async () => {
    await queue.takeTicket(db.pool, db.ids.setor)
    await queue.takeTicket(db.pool, db.ids.setor)

    // Transaksi "petugas" yang menggantung memegang kunci loket, lalu koneksinya mati.
    const hanging = await db.client()
    hanging.on('error', () => undefined) // koneksi ini memang sengaja dimatikan
    await hanging.query('BEGIN')
    await hanging.query('SELECT 1 FROM counters WHERE id = $1 FOR UPDATE', [db.ids.kasir1])
    const [{ pid }] = (await hanging.query('SELECT pg_backend_pid() AS pid')).rows
    const admin = await db.client()
    await admin.query('SELECT pg_terminate_backend($1)', [pid])
    await new Promise((r) => setTimeout(r, 200))

    const called = await queue.callNext(db.pool, at(db.ids.kasir1))
    expect(called?.ticket.code).toBe('A001')
    expect((await queue.callNext(db.pool, at(db.ids.kasir1)))?.ticket.code).toBe('A002')
  })
})

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { toCsv, validateRange } from '@shared/report'
import { exportTicketsCsv, getReport, resetToday } from '../src/main/report'
import * as queue from '../src/main/queue/service'
import { createTestDb, type TestDb } from './helpers'

let db: TestDb
beforeEach(async () => {
  db = await createTestDb()
})
afterEach(async () => {
  await db.close()
})

const today = async (): Promise<{ from: string; to: string }> => {
  const { rows } = await db.pool.query<{ d: string }>(`SELECT to_char(current_date, 'YYYY-MM-DD') AS d`)
  return { from: rows[0].d, to: rows[0].d }
}
const take = (id: number) => queue.takeTicket(db.pool, id)
const at = (counterId: number) => ({ counterId })

describe('laporan', () => {
  it('menghitung tiket per layanan dan loket, termasuk waktu tunggu & layanan', async () => {
    await take(db.ids.setor) // A001 selesai
    await take(db.ids.setor) // A002 dilewati
    await take(db.ids.setor) // A003 masih menunggu
    await take(db.ids.kredit) // B001 selesai
    await queue.callNext(db.pool, at(db.ids.kasir1))
    await queue.startServing(db.pool, at(db.ids.kasir1))
    await db.pool.query(`UPDATE tickets SET created_at = now() - interval '10 minutes' WHERE code = 'A001'`)
    await db.pool.query(`UPDATE tickets SET served_at = now() - interval '4 minutes' WHERE code = 'A001'`)
    await queue.finish(db.pool, at(db.ids.kasir1))
    await queue.callNext(db.pool, at(db.ids.kasir1))
    await queue.skip(db.pool, at(db.ids.kasir1))
    await queue.callNext(db.pool, at(db.ids.kredit1))
    await queue.finish(db.pool, at(db.ids.kredit1))

    const report = await getReport(db.pool, await today())
    const a = report.services.find((s) => s.prefix === 'A')!
    expect(a).toMatchObject({ total: 3, done: 1, missed: 1, open: 1 })
    expect(a.avgWaitMin).toBeGreaterThan(4)
    expect(a.avgServiceMin).toBeGreaterThanOrEqual(3.9)
    expect(report.services.find((s) => s.prefix === 'B')).toMatchObject({ total: 1, done: 1 })
    expect(report.services.find((s) => s.prefix === 'C')).toMatchObject({ total: 0, avgWaitMin: null })
    expect(report.counters.find((c) => c.name === 'Kasir 1')).toMatchObject({ done: 1 })
    expect(report.totals).toEqual({ total: 4, done: 2, missed: 1, open: 1 })
  })

  it('hanya menghitung tiket di dalam rentang tanggal', async () => {
    await take(db.ids.setor)
    await db.pool.query(`INSERT INTO tickets (service_id, day, number, code) VALUES ($1, current_date - 3, 9, 'A009')`, [db.ids.setor])
    const t = await today()
    expect((await getReport(db.pool, t)).totals.total).toBe(1)
    const { rows } = await db.pool.query<{ d: string }>(`SELECT to_char(current_date - 3, 'YYYY-MM-DD') AS d`)
    expect((await getReport(db.pool, { from: rows[0].d, to: t.to })).totals.total).toBe(2)
  })

  it('rentang tidak valid ditolak', async () => {
    expect(validateRange({ from: '2026-11-05', to: '2026-11-01' })).toMatch('sebelum')
    expect(validateRange({ from: '2025-01-01', to: '2026-11-01' })).toMatch('maksimal')
    expect(validateRange({ from: 'x', to: '2026-11-01' })).toMatch('tidak valid')
    await expect(getReport(db.pool, { from: 'x', to: 'y' })).rejects.toThrow('tidak valid')
  })
})

describe('ekspor CSV', () => {
  it('berisi satu baris per tiket dengan pemisah titik-koma dan BOM', async () => {
    await take(db.ids.setor)
    await queue.callNext(db.pool, at(db.ids.kasir1))
    const csv = await exportTicketsCsv(db.pool, await today())
    const lines = csv.trimEnd().split('\r\n')
    expect(csv.startsWith('﻿Tanggal;Kode;Layanan')).toBe(true)
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain(';A001;Setor / Kasir;Kasir 1;Dipanggil;')
  })

  it('sel berbahaya diberi tanda petik dan tanda kutip di-escape', () => {
    const csv = toCsv([['2026-11-03', '=CMD()', 'Layanan "X"; Y', null, 'Selesai', null, null, null, null, 1.5, null, null]])
    expect(csv).toContain(`;'=CMD();"Layanan ""X""; Y";;Selesai;`)
    expect(csv).toContain(';1,5;')
  })
})

describe('reset antrean hari ini', () => {
  it('menutup tiket yang belum selesai, tiket selesai tetap, nomor berikutnya lanjut', async () => {
    await take(db.ids.setor)
    await take(db.ids.setor)
    await take(db.ids.kredit)
    await queue.callNext(db.pool, at(db.ids.kasir1))
    await queue.finish(db.pool, at(db.ids.kasir1)) // A001 selesai
    await queue.callNext(db.pool, at(db.ids.kasir1)) // A002 dipanggil

    expect(await resetToday(db.pool)).toBe(2) // A002 + B001
    const report = await getReport(db.pool, await today())
    expect(report.totals).toEqual({ total: 3, done: 1, missed: 2, open: 0 })
    expect(await queue.callNext(db.pool, at(db.ids.kredit1))).toBeNull()
    expect((await take(db.ids.setor)).ticket.code).toBe('A003')
    expect(await resetToday(db.pool)).toBe(1)
  })

  it('mengabari semua PC lewat NOTIFY', async () => {
    const client = await db.client()
    const got: string[] = []
    client.on('notification', (m) => got.push(m.payload ?? ''))
    await client.query('LISTEN app_events')
    await resetToday(db.pool)
    await new Promise((r) => setTimeout(r, 200))
    expect(got.map((p) => JSON.parse(p).type)).toEqual(['queue.reset'])
  })
})

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AdminError } from '../src/main/admin'
import { backupIfDue, createBackup, listBackups, restoreBackup } from '../src/main/backup'
import * as queue from '../src/main/queue/service'
import { createTestDb, type TestDb } from './helpers'

let db: TestDb
let dir: string
beforeEach(async () => {
  db = await createTestDb()
  dir = mkdtempSync(join(tmpdir(), 'antrian-bak-'))
})
afterEach(async () => {
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

const at = (counterId: number) => ({ counterId })
const count = async (table: string): Promise<number> =>
  Number((await db.pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n)

async function seed(): Promise<void> {
  await queue.takeTicket(db.pool, db.ids.setor) // A001
  await queue.takeTicket(db.pool, db.ids.setor) // A002
  await queue.takeTicket(db.pool, db.ids.kredit) // B001
  await queue.callNext(db.pool, at(db.ids.kasir1))
  await queue.finish(db.pool, at(db.ids.kasir1))
  await queue.callNext(db.pool, at(db.ids.kredit1))
  await db.pool.query(`INSERT INTO settings (key, value) VALUES ('org_name', '"CU Contoh"') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`)
}

describe('backup', () => {
  it('menyimpan berkas .json.gz bernama waktu; berkas sementara tidak tertinggal', async () => {
    await seed()
    const info = await createBackup(db.pool, dir, { now: new Date(2026, 10, 3, 7, 5, 9) })
    expect(info.name).toBe('antrian-20261103-070509.json.gz')
    expect(info.size).toBeGreaterThan(100)
    expect(readdirSync(dir)).toEqual([info.name])
  })

  it('otomatis sekali sehari saja', async () => {
    const day = new Date(2026, 10, 3, 6, 0, 0)
    expect(await backupIfDue(db.pool, dir, day)).not.toBeNull()
    expect(await backupIfDue(db.pool, dir, new Date(2026, 10, 3, 18, 0, 0))).toBeNull()
    expect(await backupIfDue(db.pool, dir, new Date(2026, 10, 4, 6, 0, 0))).not.toBeNull()
    expect(listBackups(dir)).toHaveLength(2)
  })

  it('hanya menyimpan 14 backup terbaru', async () => {
    for (let d = 1; d <= 16; d++) await createBackup(db.pool, dir, { now: new Date(2026, 9, d, 6, 0, 0) })
    const names = listBackups(dir).map((b) => b.name)
    expect(names).toHaveLength(14)
    expect(names[0]).toBe('antrian-20261016-060000.json.gz')
    expect(names.at(-1)).toBe('antrian-20261003-060000.json.gz')
  })
})

describe('pemulihan', () => {
  it('mengembalikan semua data persis seperti saat backup, dan penomoran terus berlanjut', async () => {
    await seed()
    const before = (await db.pool.query(`SELECT id, code, status, counter_id FROM tickets ORDER BY id`)).rows
    const calls = await count('call_logs')
    const backup = await createBackup(db.pool, dir, { now: new Date(2026, 10, 3, 6, 0, 0) })

    // Data berubah setelah backup: tiket baru, reset, nama CU diganti, layanan baru.
    await queue.takeTicket(db.pool, db.ids.setor)
    await db.pool.query(`UPDATE tickets SET status = 'no_show'`)
    await db.pool.query(`UPDATE settings SET value = '"Nama Lain"' WHERE key = 'org_name'`)
    await db.pool.query(`DELETE FROM call_logs`)

    const safety = await restoreBackup(db.pool, dir, backup.name)
    expect(safety.beforeRestore).toBe(true)

    const after = (await db.pool.query(`SELECT id, code, status, counter_id FROM tickets ORDER BY id`)).rows
    expect(after).toEqual(before)
    expect(await count('call_logs')).toBe(calls)
    expect((await db.pool.query(`SELECT value FROM settings WHERE key = 'org_name'`)).rows[0].value).toBe('CU Contoh')

    // Nomor berikutnya melanjutkan (tidak bentrok), id baru tidak bentrok dengan yang dipulihkan.
    expect((await queue.takeTicket(db.pool, db.ids.setor)).ticket.code).toBe('A003')
    expect((await queue.takeTicket(db.pool, db.ids.kredit)).ticket.code).toBe('B002')
    expect(await queue.callNext(db.pool, at(db.ids.kasir1))).not.toBeNull()
  })

  it('membuat backup pengaman sebelum menimpa data, dan backup itu bisa dipakai membatalkan', async () => {
    await seed()
    const backup = await createBackup(db.pool, dir, { now: new Date(2026, 10, 3, 6, 0, 0) })
    await queue.takeTicket(db.pool, db.ids.setor) // A003 hanya ada di data sekarang
    const safety = await restoreBackup(db.pool, dir, backup.name)
    expect(await count('tickets')).toBe(3)
    await restoreBackup(db.pool, dir, safety.name)
    expect(await count('tickets')).toBe(4)
  })

  it('berkas rusak / nama liar / dari versi lebih baru ditolak tanpa mengubah data', async () => {
    await seed()
    writeFileSync(join(dir, 'antrian-20260101-000000.json.gz'), 'bukan gzip')
    await expect(restoreBackup(db.pool, dir, 'antrian-20260101-000000.json.gz')).rejects.toThrow('rusak')
    await expect(restoreBackup(db.pool, dir, '../../etc/passwd')).rejects.toThrow('tidak valid')
    await expect(restoreBackup(db.pool, dir, 'antrian-20260102-000000.json.gz')).rejects.toThrow('rusak')

    const tables = Object.fromEntries(['services', 'counters', 'users', 'daily_counters', 'tickets', 'call_logs', 'settings'].map((t) => [t, []]))
    const newer = { format: 1, createdAt: 'x', migrations: ['001_init', '999_masa_depan'], tables }
    writeFileSync(join(dir, 'antrian-20260103-000000.json.gz'), gzipSync(JSON.stringify(newer)))
    await expect(restoreBackup(db.pool, dir, 'antrian-20260103-000000.json.gz')).rejects.toThrow('lebih baru')
    expect(await count('tickets')).toBe(3)
  })

  it('gagal di tengah jalan → semua data lama tetap utuh', async () => {
    await seed()
    const tables: Record<string, unknown[]> = Object.fromEntries(
      ['services', 'counters', 'users', 'daily_counters', 'tickets', 'call_logs', 'settings'].map((t) => [t, []])
    )
    tables.services = [{ id: 1, code: 'X', prefix: 'X', name: 'X', audio_key: 'x', sort_order: 1, active: true }]
    // Tiket merujuk layanan yang tidak ada di backup → pelanggaran foreign key.
    tables.tickets = [{ id: 1, service_id: 99, day: '2026-11-03', number: 1, code: 'Z001', status: 'waiting' }]
    const broken = { format: 1, createdAt: 'x', migrations: ['001_init'], tables }
    writeFileSync(join(dir, 'antrian-20260104-000000.json.gz'), gzipSync(JSON.stringify(broken)))

    await expect(restoreBackup(db.pool, dir, 'antrian-20260104-000000.json.gz')).rejects.toThrow(AdminError)
    expect(await count('tickets')).toBe(3)
    expect(await count('services')).toBe(3)
  })
})

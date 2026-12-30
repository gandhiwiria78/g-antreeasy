import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { validateCounter, validateService, type ServiceInput } from '@shared/admin'
import { SETTINGS_CHANNEL } from '@shared/branding'
import { AdminError, listCountersAdmin, listServicesAdmin, moveService, saveCounter, saveService } from '../src/main/admin'
import { listCounters } from '../src/main/db/pool'
import * as queue from '../src/main/queue/service'
import { createTestDb, type TestDb } from './helpers'

let db: TestDb
beforeEach(async () => {
  db = await createTestDb()
})
afterEach(async () => {
  await db.close()
})

const newService: ServiceInput = {
  prefix: 'D',
  name: 'Asuransi',
  description: 'Klaim & pendaftaran',
  audioKey: 'meja',
  active: true
}

describe('kelola layanan', () => {
  it('daftar berisi semua layanan bawaan beserta jumlah loket aktif', async () => {
    const list = await listServicesAdmin(db.pool)
    expect(list.map((s) => [s.prefix, s.name, s.counterCount])).toEqual([
      ['A', 'Setor / Kasir', 2],
      ['B', 'Divisi Kredit', 1],
      ['C', 'Customer Service', 1]
    ])
  })

  it('layanan baru tampil paling bawah dan bisa langsung ambil tiket', async () => {
    const list = await saveService(db.pool, { ...newService, name: '  Asuransi  ' })
    const added = list.at(-1)!
    expect(added).toMatchObject({ prefix: 'D', name: 'Asuransi', code: 'LAYANAN_D', audioKey: 'meja', active: true })
    expect((await queue.takeTicket(db.pool, added.id)).ticket.code).toBe('D001')
    expect((await queue.getSnapshot(db.pool)).services.map((s) => s.prefix)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('prefix yang sudah dipakai ditolak dengan pesan jelas', async () => {
    await expect(saveService(db.pool, { ...newService, prefix: 'C' })).rejects.toThrow('Prefix C sudah dipakai')
  })

  it('prefix terkunci setelah ada tiket hari ini; nama tetap bisa diubah', async () => {
    await queue.takeTicket(db.pool, db.ids.cs)
    const base = { prefix: 'C', name: 'CS', description: '', audioKey: 'cs', active: true, id: db.ids.cs }
    await expect(saveService(db.pool, { ...base, prefix: 'E' })).rejects.toThrow(AdminError)
    const list = await saveService(db.pool, base)
    expect(list.find((s) => s.id === db.ids.cs)).toMatchObject({ name: 'CS', ticketsToday: 1 })
  })

  it('tidak bisa dinonaktifkan selama masih ada antrean; setelah kosong hilang dari layar depan', async () => {
    const t = await queue.takeTicket(db.pool, db.ids.cs)
    const off = { id: db.ids.cs, prefix: 'C', name: 'Customer Service', description: '', audioKey: 'cs', active: false }
    await expect(saveService(db.pool, off)).rejects.toThrow('Masih ada antrean')

    await queue.callNext(db.pool, { counterId: db.ids.cs1 })
    await queue.finish(db.pool, { counterId: db.ids.cs1 })
    expect((await queue.getSnapshot(db.pool)).services).toHaveLength(3)
    await saveService(db.pool, off)
    expect((await queue.getSnapshot(db.pool)).services.map((s) => s.prefix)).toEqual(['A', 'B'])
    expect((await listCounters(db.pool)).some((c) => c.id === db.ids.cs1)).toBe(false)
    await expect(queue.takeTicket(db.pool, db.ids.cs)).rejects.toThrow(queue.QueueError)
    expect(t.ticket.code).toBe('C001')
  })

  it('urutan bisa digeser naik / turun', async () => {
    let list = await moveService(db.pool, db.ids.cs, -1)
    expect(list.map((s) => s.prefix)).toEqual(['A', 'C', 'B'])
    list = await moveService(db.pool, db.ids.setor, -1) // sudah paling atas: tidak berubah
    expect(list.map((s) => s.prefix)).toEqual(['A', 'C', 'B'])
    expect((await queue.getSnapshot(db.pool)).services.map((s) => s.prefix)).toEqual(['A', 'C', 'B'])
  })

  it('validasi input', () => {
    expect(validateService(newService)).toBeNull()
    expect(validateService({ ...newService, prefix: 'd' })).toMatch('Prefix')
    expect(validateService({ ...newService, name: ' ' })).toMatch('Nama')
    expect(validateService({ ...newService, audioKey: 'tidak-ada' })).toMatch('suara tujuan')
  })
})

describe('kelola loket', () => {
  it('loket baru langsung bisa memanggil dengan nomornya sendiri', async () => {
    const list = await saveCounter(db.pool, { serviceId: db.ids.cs, number: 2, name: 'CS 2', description: 'Meja kanan', active: true })
    const cs2 = list.find((c) => c.name === 'CS 2')!
    expect(cs2).toMatchObject({ serviceId: db.ids.cs, number: 2, prefix: 'C', active: true, busy: false })

    await queue.takeTicket(db.pool, db.ids.cs)
    const called = await queue.callNext(db.pool, { counterId: cs2.id })
    expect(called).toMatchObject({ counter: { name: 'CS 2', number: 2, description: 'Meja kanan' }, service: { audioKey: 'cs' } })
    expect((await listCountersAdmin(db.pool)).find((c) => c.id === cs2.id)?.busy).toBe(true)
  })

  it('nomor ganda di layanan yang sama ditolak', async () => {
    const dup = { serviceId: db.ids.setor, number: 2, name: 'Kasir Dua', description: '', active: true }
    await expect(saveCounter(db.pool, dup)).rejects.toThrow('Nomor loket 2 sudah dipakai')
  })

  it('loket yang sedang melayani tidak bisa dinonaktifkan / dipindah; setelah selesai bisa', async () => {
    await queue.takeTicket(db.pool, db.ids.setor)
    await queue.callNext(db.pool, { counterId: db.ids.kasir2 })
    const base = { id: db.ids.kasir2, serviceId: db.ids.setor, number: 2, name: 'Kasir 2', description: '', active: true }
    await expect(saveCounter(db.pool, { ...base, active: false })).rejects.toThrow('sedang memanggil')
    await expect(saveCounter(db.pool, { ...base, serviceId: db.ids.cs })).rejects.toThrow('sedang memanggil')
    // Ganti nama tetap boleh.
    await saveCounter(db.pool, { ...base, name: 'Kasir Dua' })

    await queue.finish(db.pool, { counterId: db.ids.kasir2 })
    await saveCounter(db.pool, { ...base, active: false })
    await expect(queue.callNext(db.pool, { counterId: db.ids.kasir2 })).rejects.toThrow('nonaktif')
    expect((await queue.getSnapshot(db.pool)).counters.map((c) => c.name)).not.toContain('Kasir Dua')
  })

  it('validasi input', () => {
    const ok = { serviceId: 1, number: 3, name: 'Kasir 3', description: '', active: true }
    expect(validateCounter(ok)).toBeNull()
    expect(validateCounter({ ...ok, number: 0 })).toMatch('Nomor')
    expect(validateCounter({ ...ok, number: 100 })).toMatch('Nomor')
    expect(validateCounter({ ...ok, name: '' })).toMatch('Nama')
  })
})

describe('kabar ke semua PC', () => {
  it('perubahan dikirim lewat NOTIFY setelah tersimpan, tidak terkirim bila ditolak', async () => {
    const client = await db.client()
    const got: string[] = []
    client.on('notification', (m) => m.channel === SETTINGS_CHANNEL && got.push(m.payload ?? ''))
    await client.query(`LISTEN ${SETTINGS_CHANNEL}`)

    await expect(saveService(db.pool, { ...newService, prefix: 'A' })).rejects.toThrow()
    await saveCounter(db.pool, { serviceId: db.ids.kredit, number: 2, name: 'Kredit 2', description: '', active: true })
    await new Promise((r) => setTimeout(r, 200))
    expect(got.map((p) => JSON.parse(p).type)).toEqual(['services.changed'])
  })
})

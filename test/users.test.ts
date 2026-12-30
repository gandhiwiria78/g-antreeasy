import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { validateUser, type UserInput } from '@shared/users'
import { AdminError } from '../src/main/admin'
import { getReport } from '../src/main/report'
import * as queue from '../src/main/queue/service'
import { listUsers, login, LoginError, logout, operatorStatus, requireOperator, resetSession, saveUser } from '../src/main/users'
import { createTestDb, type TestDb } from './helpers'

let db: TestDb
beforeEach(async () => {
  resetSession()
  db = await createTestDb()
})
afterEach(async () => {
  await db.close()
})

const siti: UserInput = { username: 'Siti.Aminah', fullName: ' Siti Aminah ', password: 'rahasia1', active: true }
const today = async (): Promise<{ from: string; to: string }> => {
  const { rows } = await db.pool.query<{ d: string }>(`SELECT to_char(current_date, 'YYYY-MM-DD') AS d`)
  return { from: rows[0].d, to: rows[0].d }
}

describe('kelola akun petugas', () => {
  it('membuat akun: nama pengguna huruf kecil, kata sandi tidak disimpan polos', async () => {
    const list = await saveUser(db.pool, siti)
    expect(list).toEqual([{ id: expect.any(Number), username: 'siti.aminah', fullName: 'Siti Aminah', active: true, callCount: 0 }])
    const { rows } = await db.pool.query('SELECT password_hash, role FROM users')
    expect(rows[0].role).toBe('OPERATOR')
    expect(rows[0].password_hash).toMatch(/^scrypt\$/)
    expect(rows[0].password_hash).not.toContain('rahasia1')
  })

  it('nama pengguna ganda ditolak; akun baru wajib berkata sandi', async () => {
    await saveUser(db.pool, siti)
    await expect(saveUser(db.pool, { ...siti, username: 'SITI.aminah' })).rejects.toThrow('sudah dipakai')
    await expect(saveUser(db.pool, { ...siti, username: 'budi', password: '' })).rejects.toThrow(AdminError)
    expect(validateUser({ ...siti, username: 'a b' })).toMatch('Nama pengguna')
    expect(validateUser({ ...siti, password: 'abc' })).toMatch('Kata sandi')
  })

  it('mengubah akun tanpa mengisi kata sandi tidak mengganti kata sandi lama', async () => {
    const [u] = await saveUser(db.pool, siti)
    await saveUser(db.pool, { ...siti, id: u.id, fullName: 'Siti A.', password: '' })
    await expect(login(db.pool, 'siti.aminah', 'rahasia1')).resolves.toMatchObject({ fullName: 'Siti A.' })
    logout()
    await saveUser(db.pool, { ...siti, id: u.id, password: 'baru1234' })
    await expect(login(db.pool, 'siti.aminah', 'rahasia1')).rejects.toThrow(LoginError)
    await expect(login(db.pool, 'siti.aminah', 'baru1234')).resolves.toBeTruthy()
  })
})

describe('login petugas', () => {
  it('tanpa akun aktif pemanggil tetap bisa dipakai tanpa nama', async () => {
    expect(await operatorStatus(db.pool)).toEqual({ required: false, operator: null })
    expect(await requireOperator(db.pool)).toBeNull()
  })

  it('ada akun aktif → wajib masuk; nama pengguna tidak peka huruf besar', async () => {
    const [u] = await saveUser(db.pool, siti)
    await expect(requireOperator(db.pool)).rejects.toThrow('masuk dulu')
    await login(db.pool, ' SITI.AMINAH ', 'rahasia1')
    expect(await requireOperator(db.pool)).toBe(u.id)
    logout()
    await expect(requireOperator(db.pool)).rejects.toThrow(queue.QueueError)
  })

  it('kata sandi salah / akun tidak ada memberi pesan yang sama', async () => {
    await saveUser(db.pool, siti)
    const wrongPass = await login(db.pool, 'siti.aminah', 'salah').catch((e: Error) => e.message)
    const noUser = await login(db.pool, 'tidak.ada', 'salah').catch((e: Error) => e.message)
    expect(wrongPass).toBe('Nama pengguna atau kata sandi salah.')
    expect(noUser).toBe(wrongPass)
  })

  it('terkunci sementara setelah 5 kali salah, bahkan dengan kata sandi benar', async () => {
    await saveUser(db.pool, siti)
    for (let i = 0; i < 5; i++) await expect(login(db.pool, 'siti.aminah', 'salah')).rejects.toThrow('salah')
    await expect(login(db.pool, 'siti.aminah', 'rahasia1')).rejects.toThrow('Terlalu banyak salah')
  })

  it('akun yang dinonaktifkan langsung kehilangan sesi', async () => {
    const [u] = await saveUser(db.pool, siti)
    await login(db.pool, 'siti.aminah', 'rahasia1')
    await saveUser(db.pool, { ...siti, id: u.id, password: '', active: false })
    expect(await operatorStatus(db.pool)).toEqual({ required: false, operator: null })
    await expect(login(db.pool, 'siti.aminah', 'rahasia1')).rejects.toThrow(LoginError)
  })
})

describe('petugas tercatat di panggilan dan laporan', () => {
  it('user_id masuk ke tiket dan call_logs; laporan per petugas dan jumlah panggilan', async () => {
    const [u] = await saveUser(db.pool, siti)
    await login(db.pool, 'siti.aminah', 'rahasia1')
    const userId = await requireOperator(db.pool)

    await queue.takeTicket(db.pool, db.ids.setor)
    await queue.takeTicket(db.pool, db.ids.setor)
    await queue.callNext(db.pool, { counterId: db.ids.kasir1, userId })
    await queue.recall(db.pool, { counterId: db.ids.kasir1, userId })
    await queue.finish(db.pool, { counterId: db.ids.kasir1, userId })
    await queue.callNext(db.pool, { counterId: db.ids.kasir1, userId: null }) // tanpa nama

    const { rows } = await db.pool.query(`SELECT code, user_id FROM tickets ORDER BY id`)
    expect(rows.map((r) => [r.code, r.user_id])).toEqual([['A001', u.id], ['A002', null]])
    expect((await listUsers(db.pool))[0].callCount).toBe(2) // panggil + panggil ulang

    const report = await getReport(db.pool, await today())
    expect(report.operators).toEqual([{ userId: u.id, fullName: 'Siti Aminah', done: 1, avgServiceMin: expect.any(Number) }])
  })
})

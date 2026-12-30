import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SETTINGS_CHANNEL, validateBranding } from '@shared/branding'
import { BrandingError, getBranding, getLogo, saveBranding } from '../src/main/branding'
import { getSnapshot } from '../src/main/queue/service'
import { createTestDb, type TestDb } from './helpers'

let db: TestDb
beforeEach(async () => {
  db = await createTestDb()
})
afterEach(async () => {
  await db.close()
})

const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const base = { orgName: 'CU Sejahtera', orgSubtitle: 'Cabang Utama', runningText: 'Selamat datang' }

describe('identitas CU', () => {
  it('bawaan: nama dari migrasi, tanpa logo', async () => {
    expect(await getBranding(db.pool)).toMatchObject({ orgName: 'Credit Union', logoVersion: null })
    expect(await getLogo(db.pool)).toBeNull()
  })

  it('menyimpan nama + logo; snapshot hanya membawa versi logo, bukan datanya', async () => {
    const saved = await saveBranding(db.pool, { ...base, orgName: '  CU Sejahtera  ', logo: LOGO })
    expect(saved).toMatchObject({ orgName: 'CU Sejahtera', orgSubtitle: 'Cabang Utama', runningText: 'Selamat datang' })
    expect(saved.logoVersion).toMatch(/^\d{4}-/)
    expect(await getLogo(db.pool)).toBe(LOGO)

    const snap = await getSnapshot(db.pool)
    expect(snap.branding.logoVersion).toBe(saved.logoVersion)
    expect(JSON.stringify(snap)).not.toContain('base64')
  })

  it('logo undefined = tidak diubah, null = dihapus', async () => {
    const first = await saveBranding(db.pool, { ...base, logo: LOGO })
    const kept = await saveBranding(db.pool, { ...base, orgName: 'CU Baru' })
    expect(kept.logoVersion).toBe(first.logoVersion)
    expect(await getLogo(db.pool)).toBe(LOGO)

    const removed = await saveBranding(db.pool, { ...base, logo: null })
    expect(removed.logoVersion).toBeNull()
    expect(await getLogo(db.pool)).toBeNull()
  })

  it('menolak input yang melanggar ketentuan tanpa mengubah data', async () => {
    await expect(saveBranding(db.pool, { ...base, orgName: ' ' })).rejects.toThrow(BrandingError)
    await expect(saveBranding(db.pool, { ...base, orgName: 'x'.repeat(33) })).rejects.toThrow('maksimal 32')
    await expect(saveBranding(db.pool, { ...base, logo: 'data:image/jpeg;base64,AAAA' })).rejects.toThrow('PNG')
    await expect(saveBranding(db.pool, { ...base, logo: 'data:image/png;base64,' + 'A'.repeat(400_000) })).rejects.toThrow('terlalu besar')
    expect((await getBranding(db.pool)).orgName).toBe('Credit Union')
    expect(validateBranding(base)).toBeNull()
  })

  it('mengabari semua PC lewat NOTIFY setelah tersimpan', async () => {
    const listener = await db.client()
    const got: string[] = []
    listener.on('notification', (n) => got.push(`${n.channel}:${n.payload}`))
    await listener.query(`LISTEN ${SETTINGS_CHANNEL}`)
    await saveBranding(db.pool, base)
    await expect.poll(() => got).toEqual([`${SETTINGS_CHANNEL}:{"type":"branding.changed"}`])
  })
})

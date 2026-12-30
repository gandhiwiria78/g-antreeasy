import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feedUrlFor } from '@shared/update'
import { resolveInside, startUpdateServer, stopUpdateServer } from '../src/main/updateServer'

let root: string
let dir: string
// Port berbeda tiap tes: koneksi keep-alive fetch tidak dipakai ulang ke server tes sebelumnya.
let PORT = 38_080
const url = (p: string): string => `http://127.0.0.1:${PORT}${p}`

beforeEach(async () => {
  PORT++
  root = mkdtempSync(join(tmpdir(), 'antrian-upd-'))
  dir = join(root, 'updates')
  mkdirSync(dir)
  writeFileSync(join(dir, 'latest.yml'), 'version: 1.2.3\n')
  writeFileSync(join(dir, 'setup.exe'), Buffer.from('0123456789'))
  writeFileSync(join(root, 'rahasia.txt'), 'jangan bocor')
  await startUpdateServer(dir, PORT)
})
afterEach(async () => {
  await stopUpdateServer()
  rmSync(root, { recursive: true, force: true })
})

describe('server pembaruan', () => {
  it('menyajikan latest.yml dan installer', async () => {
    const yml = await fetch(url('/latest.yml'))
    expect(yml.status).toBe(200)
    expect(await yml.text()).toBe('version: 1.2.3\n')
    const exe = await fetch(url('/setup.exe'))
    expect(exe.headers.get('content-length')).toBe('10')
  })

  it('mendukung unduhan sebagian (Range)', async () => {
    const res = await fetch(url('/setup.exe'), { headers: { Range: 'bytes=2-5' } })
    expect(res.status).toBe(206)
    expect(res.headers.get('content-range')).toBe('bytes 2-5/10')
    expect(await res.text()).toBe('2345')
    const tail = await fetch(url('/setup.exe'), { headers: { Range: 'bytes=-3' } })
    expect(await tail.text()).toBe('789')
    expect((await fetch(url('/setup.exe'), { headers: { Range: 'bytes=50-60' } })).status).toBe(416)
  })

  it('menolak keluar dari folder dan metode selain GET/HEAD', async () => {
    expect((await fetch(url('/nama-tidak-ada.yml'))).status).toBe(404)
    expect((await fetch(url('/%2e%2e/rahasia.txt'))).status).toBe(404)
    expect((await fetch(url('/..%2Frahasia.txt'))).status).toBe(404)
    expect((await fetch(url('/'), { method: 'POST', body: 'x' })).status).toBe(405)
  })

  it('resolveInside: path berbahaya ditolak', () => {
    expect(resolveInside(dir, '/latest.yml')).toBe(join(dir, 'latest.yml'))
    expect(resolveInside(dir, '/latest.yml?x=1')).toBe(join(dir, 'latest.yml'))
    expect(resolveInside(dir, '/../rahasia.txt')).toBeNull()
    expect(resolveInside(dir, '/..\\rahasia.txt')).toBeNull()
    expect(resolveInside(dir, '/%00')).toBeNull()
    expect(resolveInside(dir, '/')).toBeNull() // folder, bukan file
  })

  it('alamat sumber pembaruan mengikuti alamat server database', () => {
    expect(feedUrlFor('192.168.1.10')).toBe('http://192.168.1.10:8080/')
    expect(feedUrlFor('127.0.0.1')).toBe('http://127.0.0.1:8080/')
  })
})

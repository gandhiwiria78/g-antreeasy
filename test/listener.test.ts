import { connect, createServer, type AddressInfo, type Socket } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { QueueEvent } from '@shared/queue'
import { QueueListener } from '../src/main/queue/listener'
import * as queue from '../src/main/queue/service'
import { createTestDb, type TestDb } from './helpers'

let db: TestDb
const listeners: QueueListener[] = []

beforeEach(async () => {
  db = await createTestDb()
})
afterEach(async () => {
  await Promise.all(listeners.splice(0).map((l) => l.stop()))
  await db.close()
})

function makeListener(appName: string, heartbeatMs = 5000) {
  const events: QueueEvent[] = []
  const downs: Error[] = []
  const listener = new QueueListener({
    connection: { host: '127.0.0.1', port: db.port, user: 'postgres', database: db.database, application_name: appName },
    onEvent: (e) => events.push(e),
    onDown: (e) => downs.push(e),
    heartbeatMs
  })
  listeners.push(listener)
  return { listener, events, downs }
}

/** Putuskan koneksi listener dari sisi server, seperti server restart / koneksi dibunuh. */
async function killBackend(appName: string): Promise<number> {
  const { rows } = await db.pool.query(
    'SELECT pg_terminate_backend(pid) AS ok FROM pg_stat_activity WHERE application_name = $1',
    [appName]
  )
  return rows.length
}

describe('QueueListener', () => {
  it('menerima event dari aksi di koneksi lain', async () => {
    const { listener, events } = makeListener('l-events')
    await listener.start()

    await queue.takeTicket(db.pool, db.ids.setor)
    await queue.callNext(db.pool, { counterId: db.ids.kasir1 })

    await expect.poll(() => events.length).toBe(2)
    expect(events.map((e) => e.type)).toEqual(['ticket.created', 'ticket.called'])
    expect(events[1]).toMatchObject({ ticket: { code: 'A001' }, counter: { name: 'Kasir 1' } })
  })

  it('memanggil onDown sekali saat koneksi diputus server, lalu bisa diganti listener baru', async () => {
    const first = makeListener('l-kill')
    await first.listener.start()
    expect(await killBackend('l-kill')).toBe(1)

    await expect.poll(() => first.downs.length).toBe(1)
    await new Promise((r) => setTimeout(r, 300))
    expect(first.downs).toHaveLength(1)

    // Event selama putus tidak diterima listener lama.
    await queue.takeTicket(db.pool, db.ids.setor)
    const second = makeListener('l-kill-2')
    await second.listener.start()
    await queue.takeTicket(db.pool, db.ids.setor)

    await expect.poll(() => second.events.length).toBe(1)
    expect(second.events[0].ticket.code).toBe('A002')
    expect(first.events).toHaveLength(0)
  })

  it('heartbeat mendeteksi kabel LAN dicabut (koneksi diam tanpa ditutup)', async () => {
    // Proxy TCP di antara listener dan server; "freeze" berhenti meneruskan data tanpa menutup
    // socket — sama seperti kabel dicabut: TCP tidak tahu koneksinya mati.
    const sockets: Socket[] = []
    let frozen = false
    const proxy = createServer((client) => {
      const upstream = connect(db.port, '127.0.0.1')
      sockets.push(client, upstream)
      client.on('data', (d) => !frozen && upstream.write(d))
      upstream.on('data', (d) => !frozen && client.write(d))
      client.on('error', () => undefined)
      upstream.on('error', () => undefined)
    })
    await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r))
    const port = (proxy.address() as AddressInfo).port

    const downs: Error[] = []
    const listener = new QueueListener({
      connection: { host: '127.0.0.1', port, user: 'postgres', database: db.database },
      onEvent: () => undefined,
      onDown: (e) => downs.push(e),
      heartbeatMs: 200,
      heartbeatTimeoutMs: 500
    })
    listeners.push(listener)
    await listener.start()

    frozen = true
    const t0 = Date.now()
    await expect.poll(() => downs.length, { timeout: 5000 }).toBe(1)
    expect(Date.now() - t0).toBeLessThan(2000)

    sockets.forEach((s) => s.destroy())
    await new Promise((r) => proxy.close(r))
  })

  it('stop() tidak memicu onDown', async () => {
    const { listener, downs } = makeListener('l-stop', 100)
    await listener.start()
    await listener.stop()
    await new Promise((r) => setTimeout(r, 400))
    expect(downs).toHaveLength(0)
    expect(await killBackend('l-stop')).toBe(0)
  })

  it('start() gagal bila server tidak bisa dihubungi', async () => {
    const listener = new QueueListener({
      connection: { host: '127.0.0.1', port: 1, user: 'postgres', database: db.database },
      onEvent: () => undefined,
      onDown: () => undefined
    })
    await expect(listener.start()).rejects.toThrow()
  })
})

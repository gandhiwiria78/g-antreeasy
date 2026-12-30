// Koneksi khusus LISTEN untuk event antrian. Satu instance = satu koneksi; begitu putus
// (server mati, kabel LAN dicabut, koneksi dibunuh) onDown dipanggil sekali dan instance
// selesai — supervisor membuat instance baru saat menyambung ulang.
import pg from 'pg'
import { SETTINGS_CHANNEL } from '@shared/branding'
import { QUEUE_CHANNEL, type QueueEvent } from '@shared/queue'

export interface ListenerOptions {
  connection: pg.ClientConfig
  onEvent(event: QueueEvent): void
  /** Pengaturan bersama berubah (mis. nama/logo CU) — kanal SETTINGS_CHANNEL. */
  onSettingsChanged?(): void
  onDown(error: Error): void
  /**
   * Kabel LAN yang dicabut tidak memutus TCP secara langsung; query kecil berkala dengan
   * batas waktu memastikan putusnya koneksi terdeteksi dalam hitungan detik.
   */
  heartbeatMs?: number
  heartbeatTimeoutMs?: number
}

export class QueueListener {
  private client: pg.Client | null = null
  private heartbeat: ReturnType<typeof setInterval> | null = null
  private finished = false

  constructor(private readonly opts: ListenerOptions) {}

  async start(): Promise<void> {
    const { heartbeatMs = 5000, heartbeatTimeoutMs = 4000 } = this.opts
    const client = new pg.Client({
      ...this.opts.connection,
      keepAlive: true,
      query_timeout: heartbeatTimeoutMs,
      connectionTimeoutMillis: 5000
    })
    this.client = client

    client.on('notification', (msg) => {
      if (msg.channel === SETTINGS_CHANNEL) return this.opts.onSettingsChanged?.()
      if (msg.channel !== QUEUE_CHANNEL || !msg.payload) return
      try {
        this.opts.onEvent(JSON.parse(msg.payload) as QueueEvent)
      } catch (err) {
        console.error('[listener] payload tidak valid:', err)
      }
    })
    client.on('error', (err) => this.down(err))
    client.on('end', () => this.down(new Error('Koneksi ditutup server')))

    try {
      await client.connect()
      await client.query(`LISTEN ${QUEUE_CHANNEL}; LISTEN ${SETTINGS_CHANNEL}`)
    } catch (err) {
      this.finished = true
      this.cleanup()
      throw err
    }

    this.heartbeat = setInterval(() => {
      client.query('SELECT 1').catch((err: Error) => this.down(err))
    }, heartbeatMs)
  }

  async stop(): Promise<void> {
    this.finished = true
    this.cleanup()
  }

  private down(err: Error): void {
    if (this.finished) return
    this.finished = true
    this.cleanup()
    this.opts.onDown(err)
  }

  private cleanup(): void {
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.heartbeat = null
    const client = this.client
    this.client = null
    if (client) {
      client.removeAllListeners('notification')
      // Tetap tangani error setelah dilepas agar tidak menjadi uncaught exception.
      client.on('error', () => undefined)
      client.end().catch(() => undefined)
    }
  }
}

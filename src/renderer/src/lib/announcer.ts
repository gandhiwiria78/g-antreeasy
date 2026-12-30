// Pemutar suara panggilan: rangkaian file per kata diputar menyambung lewat Web Audio API.
// Panggilan yang datang bersamaan (Kasir & CS) diantrekan FIFO sehingga tidak bertumpuk.
import { ref } from 'vue'
import { audioUrl } from '@shared/api'
import type { PlayItem } from '@shared/speech'

interface Job {
  /** Kunci penggabung: panggilan ulang tiket yang sama selagi masih antre tidak diputar dua kali. */
  id: string
  items: PlayItem[]
}

export interface AnnouncerLogEntry {
  id: string
  /** File yang benar-benar diputar (rekaman bilangan utuh atau rangkaian kata). */
  words: string[]
  missing: string[]
  startedAt: number
  endedAt: number
}

const GAP_S = 0.06 // jeda antar kata
const PAUSE_MS = 700 // jeda antar panggilan
const MAX_QUEUE = 6

export class Announcer {
  readonly speaking = ref(false)
  /** Riwayat pemutaran (terbaru di belakang) — untuk pemeriksaan & pengujian. */
  readonly log: AnnouncerLogEntry[] = []

  private ctx: AudioContext | null = null
  private buffers = new Map<string, Promise<AudioBuffer | null>>()
  private queue: Job[] = []
  private running = false

  private context(): AudioContext {
    this.ctx ??= new AudioContext()
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  private load(key: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(key)
    if (!p) {
      p = fetch(audioUrl(key))
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((data) => (data ? this.context().decodeAudioData(data) : null))
        .catch(() => null)
      // File yang belum ada jangan disimpan permanen: mungkin rekamannya ditambahkan nanti.
      p.then((b) => b === null && this.buffers.delete(key))
      this.buffers.set(key, p)
    }
    return p
  }

  /** Muat file lebih awal agar panggilan pertama tidak tertunda. */
  preload(keys: string[]): void {
    keys.forEach((k) => void this.load(k))
  }

  /** Lupakan cache (mis. setelah rekaman di folder diganti). */
  reload(): void {
    this.buffers.clear()
  }

  enqueue(id: string, items: PlayItem[]): void {
    if (this.queue.some((j) => j.id === id)) return
    this.queue.push({ id, items })
    if (this.queue.length > MAX_QUEUE) this.queue.shift()
    if (!this.running) void this.run()
  }

  private async run(): Promise<void> {
    this.running = true
    this.speaking.value = true
    try {
      while (this.queue.length) {
        const job = this.queue.shift()!
        await this.play(job)
        if (this.queue.length) await sleep(PAUSE_MS)
      }
    } finally {
      this.running = false
      this.speaking.value = false
    }
  }

  /** Rekaman bilangan utuh bila ada, kalau tidak rangkaian katanya. */
  private async resolve(items: PlayItem[]): Promise<{ key: string; buffer: AudioBuffer | null }[]> {
    const steps = await Promise.all(
      items.map(async (item) => {
        if (typeof item === 'string') return [{ key: item, buffer: await this.load(item) }]
        const whole = await this.load(item.key)
        if (whole) return [{ key: item.key, buffer: whole }]
        return Promise.all(item.fallback.map(async (key) => ({ key, buffer: await this.load(key) })))
      })
    )
    return steps.flat()
  }

  private async play(job: Job): Promise<void> {
    const ctx = this.context()
    const steps = await this.resolve(job.items)
    const words = steps.map((s) => s.key)
    const buffers = steps.map((s) => s.buffer)
    const missing = steps.filter((s) => !s.buffer).map((s) => s.key)
    if (missing.length) console.warn('[suara] file belum ada:', missing.join(', '))

    // Jadwalkan semua kata sekaligus agar menyambung rapi tanpa jeda acak dari timer.
    const startAt = ctx.currentTime + 0.05
    let t = startAt
    for (const buffer of buffers) {
      if (!buffer) continue
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.connect(ctx.destination)
      src.start(t)
      t += buffer.duration + GAP_S
    }
    const startedAt = Date.now()
    await sleep((t - ctx.currentTime) * 1000)
    this.log.push({ id: job.id, words, missing, startedAt, endedAt: Date.now() })
    if (this.log.length > 50) this.log.shift()
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, ms)))

/** Satu pemutar per jendela. */
export const announcer = new Announcer()
// Akses untuk pemeriksaan dari DevTools / pengujian otomatis.
;(window as unknown as { __announcer: Announcer }).__announcer = announcer

// Model data antrian yang dipakai main, preload, dan renderer.
// Semua waktu berupa string ISO 8601; tanggal (day) berupa 'YYYY-MM-DD'.

export type TicketStatus = 'waiting' | 'called' | 'serving' | 'done' | 'skipped' | 'no_show'

export interface Ticket {
  id: number
  serviceId: number
  day: string
  number: number
  /** Nomor yang dicetak & ditampilkan, mis. 'A001'. */
  code: string
  status: TicketStatus
  counterId: number | null
  userId: number | null
  createdAt: string
  calledAt: string | null
  servedAt: string | null
  finishedAt: string | null
}

export interface ServiceInfo {
  id: number
  code: string
  prefix: string
  name: string
  /** Nama file suara tujuan, mis. 'kasir' atau 'customer-service'. */
  audioKey: string
  description: string | null
}

export interface CounterInfo {
  id: number
  serviceId: number
  number: number
  name: string
  /** Keterangan lokasi, mis. 'Meja tunai barat'. */
  description: string | null
}

export type QueueEventType =
  | 'ticket.created'
  | 'ticket.called'
  | 'ticket.recalled'
  | 'ticket.serving'
  | 'ticket.finished'
  | 'ticket.skipped'

/** Payload NOTIFY di channel `queue_events` — cukup untuk display & suara tanpa query ulang. */
export interface QueueEvent {
  type: QueueEventType
  ticket: Ticket
  service: ServiceInfo
  counter: CounterInfo | null
  at: string
}

export const QUEUE_CHANNEL = 'queue_events'

export interface ServiceQueueState extends ServiceInfo {
  waiting: number
  /** Nomor terakhir yang sudah dicetak hari ini (0 bila belum ada). */
  lastNumber: number
  /** Kode tiket yang akan dicetak berikutnya, mis. 'A013'. */
  nextCode: string
  /** Kode tiket menunggu paling depan (yang akan dipanggil berikutnya), null bila kosong. */
  nextWaitingCode: string | null
  /** Tiket berstatus selesai hari ini. */
  doneToday: number
}

export interface CounterQueueState extends CounterInfo {
  serviceName: string
  active: Ticket | null
}

/** Panggilan (atau panggil ulang) terbaru per tiket, dari call_logs. */
export interface RecentCall {
  /** id call_logs — berubah setiap panggil/panggil ulang; dipakai display untuk memicu efek. */
  logId: number
  ticketId: number
  code: string
  prefix: string
  status: TicketStatus
  serviceName: string
  audioKey: string
  counterId: number
  counterName: string
  counterDescription: string | null
  /** Waktu panggilan terakhir (panggil atau panggil ulang). */
  calledAt: string
  /** Berapa kali tiket ini dipanggil (1 = panggilan pertama). */
  callCount: number
}

export interface Branding {
  orgName: string
  orgSubtitle: string
  runningText: string
  /**
   * Penanda versi logo (waktu diubah); null = tanpa logo. Data logo sendiri diambil terpisah
   * (branding.logo()) agar snapshot yang sering diambil tetap kecil.
   */
  logoVersion: string | null
}

/** Keadaan lengkap antrian hari ini — dipakai saat start & setelah reconnect. */
export interface QueueSnapshot {
  day: string
  branding: Branding
  services: ServiceQueueState[]
  counters: CounterQueueState[]
  /** Terbaru di depan; elemen pertama = panggilan yang sedang diumumkan. */
  recentCalls: RecentCall[]
}

/** Kelas warna layanan (lihat .tone-a/.tone-b/.tone-c di main.css). */
export function serviceTone(prefix: string): 'tone-a' | 'tone-b' | 'tone-c' {
  return prefix === 'A' ? 'tone-a' : prefix === 'B' ? 'tone-b' : 'tone-c'
}

export function formatTicketCode(prefix: string, number: number): string {
  return prefix + String(number)
}

// Pembaruan aplikasi lewat LAN: PC server menyajikan folder `updates` lewat HTTP, PC lain mengunduhnya.

/** Port HTTP server pembaruan di PC server. */
export const UPDATE_PORT = 8080

export type UpdateState =
  | 'disabled' // aplikasi development / belum terpasang
  | 'idle'
  | 'checking'
  | 'none' // sudah versi terbaru
  | 'downloading'
  | 'downloaded' // siap dipasang
  | 'error'

export interface UpdateStatus {
  state: UpdateState
  /** Versi aplikasi yang sedang berjalan. */
  current: string
  /** Versi baru yang ditemukan / diunduh. */
  next: string | null
  /** Kemajuan unduhan 0–100. */
  percent: number | null
  /** Penjelasan untuk operator (alasan nonaktif / pesan kesalahan). */
  message: string | null
  /** Alamat tempat pembaruan dicari. */
  feedUrl: string | null
  /** PC ini menyajikan pembaruan untuk PC lain. */
  serving: boolean
}

/** Alamat folder pembaruan: PC server itu sendiri (host database) pada port UPDATE_PORT. */
export const feedUrlFor = (dbHost: string): string => `http://${dbHost}:${UPDATE_PORT}/`

// Laporan antrean (halaman Admin): ringkasan per layanan / loket dan ekspor CSV rincian tiket.

export interface ReportRange {
  /** 'YYYY-MM-DD', termasuk. */
  from: string
  /** 'YYYY-MM-DD', termasuk. */
  to: string
}

export interface ServiceReportRow {
  serviceId: number
  prefix: string
  name: string
  total: number
  done: number
  /** Dilewati atau tidak hadir / dibatalkan. */
  missed: number
  /** Belum selesai saat laporan dibuat (menunggu / dipanggil / dilayani). */
  open: number
  /** Rata-rata menit dari ambil nomor sampai dipanggil; null bila belum ada data. */
  avgWaitMin: number | null
  /** Rata-rata menit dari mulai dilayani (atau dipanggil) sampai selesai. */
  avgServiceMin: number | null
}

export interface CounterReportRow {
  counterId: number
  name: string
  serviceName: string
  done: number
  avgServiceMin: number | null
}

export interface OperatorReportRow {
  userId: number
  fullName: string
  done: number
  avgServiceMin: number | null
}

export interface Report {
  range: ReportRange
  services: ServiceReportRow[]
  counters: CounterReportRow[]
  /** Petugas yang memanggil tiket di rentang ini. */
  operators: OperatorReportRow[]
  totals: { total: number; done: number; missed: number; open: number }
}

/** Batas rentang agar query tetap ringan (satu tahun). */
export const REPORT_MAX_DAYS = 366

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** null bila valid, selain itu pesan kesalahan untuk ditampilkan. */
export function validateRange(r: ReportRange): string | null {
  if (!DAY.test(r.from) || !DAY.test(r.to) || Number.isNaN(Date.parse(r.from)) || Number.isNaN(Date.parse(r.to))) {
    return 'Tanggal laporan tidak valid.'
  }
  if (r.from > r.to) return 'Tanggal awal harus sebelum tanggal akhir.'
  const days = (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 + 1
  if (days > REPORT_MAX_DAYS) return `Rentang laporan maksimal ${REPORT_MAX_DAYS} hari.`
  return null
}

/** Menit → teks singkat, mis. '4,5 mnt'. */
export function formatMinutes(min: number | null): string {
  if (min === null) return '—'
  return `${min.toLocaleString('id-ID', { maximumFractionDigits: 1 })} mnt`
}

const CSV_HEADER = [
  'Tanggal',
  'Kode',
  'Layanan',
  'Loket',
  'Status',
  'Ambil nomor',
  'Dipanggil',
  'Mulai dilayani',
  'Selesai',
  'Tunggu (mnt)',
  'Layanan (mnt)',
  'Petugas'
]

export const STATUS_LABELS: Record<string, string> = {
  waiting: 'Menunggu',
  called: 'Dipanggil',
  serving: 'Dilayani',
  done: 'Selesai',
  skipped: 'Dilewati',
  no_show: 'Tidak hadir / dibatalkan'
}

export type CsvRow = (string | number | null)[]

/**
 * CSV untuk Excel Indonesia: pemisah titik-koma, desimal koma, BOM UTF-8.
 * Sel yang diawali = + - @ diberi tanda petik agar tidak dibaca sebagai rumus.
 */
export function toCsv(rows: CsvRow[]): string {
  const cell = (v: string | number | null): string => {
    if (v === null) return ''
    let s = typeof v === 'number' ? String(v).replace('.', ',') : v
    if (/^[=+\-@]/.test(s) && typeof v === 'string') s = `'${s}`
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return '﻿' + [CSV_HEADER, ...rows].map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n'
}

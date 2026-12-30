// Kelola layanan & loket dari halaman Admin (berlaku untuk semua PC). Ketentuan di sini dipakai
// form Admin (validasi saat mengetik) dan main process (validasi sebelum menyimpan).
import type { CounterInfo, ServiceInfo } from './queue'

export const ADMIN_RULES = {
  serviceNameMax: 40,
  counterNameMax: 24,
  descriptionMax: 80,
  /** Nomor loket diucapkan ("kasir dua"); 1–99 cukup untuk satu kantor. */
  counterNumberMax: 99
} as const

/** Huruf prefix yang sudah ada rekaman suaranya (huruf lain tetap boleh, tapi perlu rekaman sendiri). */
export const RECORDED_PREFIXES = 'ABCDEFGH'

/** Kata tujuan panggilan ("silakan menuju …") yang tersedia sebagai rekaman. */
export const DESTINATION_WORDS: { key: string; label: string }[] = [
  { key: 'kasir', label: 'Kasir' },
  { key: 'customer-service', label: 'Divisi Kredit' },
  { key: 'cs', label: 'Customer Service' },
  { key: 'teller', label: 'Teller' },
  { key: 'meja', label: 'Meja' },
  { key: 'loket', label: 'Loket' },
  { key: 'counter', label: 'Counter' }
]

export const destinationLabel = (key: string): string =>
  DESTINATION_WORDS.find((w) => w.key === key)?.label ?? key

export interface ServiceAdmin extends ServiceInfo {
  sortOrder: number
  active: boolean
  /** Jumlah loket aktif. */
  counterCount: number
  /** Tiket yang sudah diambil hari ini (prefix tidak bisa diubah bila > 0). */
  ticketsToday: number
}

export interface CounterAdmin extends CounterInfo {
  active: boolean
  serviceName: string
  prefix: string
  /** Sedang memanggil / melayani tiket — tidak bisa dinonaktifkan atau dipindah layanan. */
  busy: boolean
}

export interface ServiceInput {
  /** Kosong = layanan baru. */
  id?: number
  prefix: string
  name: string
  description: string
  audioKey: string
  active: boolean
}

export interface CounterInput {
  /** Kosong = loket baru. */
  id?: number
  serviceId: number
  number: number
  name: string
  description: string
  active: boolean
}

/** null bila valid, selain itu pesan kesalahan untuk ditampilkan. */
export function validateService(input: ServiceInput): string | null {
  const r = ADMIN_RULES
  if (!/^[A-Z]$/.test(input.prefix)) return 'Prefix harus satu huruf A–Z.'
  const name = input.name.trim()
  if (name.length < 2) return 'Nama layanan wajib diisi.'
  if (name.length > r.serviceNameMax) return `Nama layanan maksimal ${r.serviceNameMax} karakter.`
  if (input.description.trim().length > r.descriptionMax) return `Keterangan maksimal ${r.descriptionMax} karakter.`
  if (!DESTINATION_WORDS.some((w) => w.key === input.audioKey)) return 'Pilih suara tujuan panggilan.'
  return null
}

export function validateCounter(input: CounterInput): string | null {
  const r = ADMIN_RULES
  if (!Number.isInteger(input.serviceId) || input.serviceId <= 0) return 'Pilih layanan loket.'
  if (!Number.isInteger(input.number) || input.number < 1 || input.number > r.counterNumberMax) {
    return `Nomor loket harus 1–${r.counterNumberMax}.`
  }
  const name = input.name.trim()
  if (name.length < 2) return 'Nama loket wajib diisi.'
  if (name.length > r.counterNameMax) return `Nama loket maksimal ${r.counterNameMax} karakter.`
  if (input.description.trim().length > r.descriptionMax) return `Keterangan maksimal ${r.descriptionMax} karakter.`
  return null
}

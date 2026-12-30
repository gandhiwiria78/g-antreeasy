// Tipe yang dipakai bersama oleh main, preload, dan renderer.

export type Role = 'DISPLAY' | 'CALLER' | 'ADMIN'

export const ROLE_LABELS: Record<Role, string> = {
  DISPLAY: 'Display & Ambil Tiket (PC depan)',
  CALLER: 'Pemanggil (Kasir / Kredit / CS)',
  ADMIN: 'Admin'
}

export interface DbConfig {
  host: string
  port: number
  database: string
  user: string
  password: string
}

/** Konfigurasi lokal per PC, disimpan di userData/config.json. */
export interface AppConfig {
  role: Role | null
  db: DbConfig
  /**
   * PC ini menjalankan server PostgreSQL bawaan aplikasi. PC lain konek ke IP PC ini;
   * PC ini sendiri konek ke 127.0.0.1.
   */
  server: { enabled: boolean }
  /** Nomor loket untuk peran CALLER (mis. Kasir 1, CS 2). */
  counterId: number | null
  /** Printer struk (peran DISPLAY). */
  printer: PrinterConfig
  /** Jalankan aplikasi otomatis saat Windows menyala (hanya build terpasang). */
  autoStart: boolean
  /** Hash scrypt PIN admin untuk membuka Setup dari layar peran; null = tanpa PIN. */
  adminPinHash: string | null
}

export type PaperWidth = 58 | 80

export interface PrinterConfig {
  /** Nama printer Windows; null = tidak mencetak. */
  name: string | null
  paperWidth: PaperWidth
}

/**
 * Bentuk konfigurasi yang dikirim ke renderer: password & hash PIN tidak pernah ikut,
 * hanya penanda apakah sudah tersimpan.
 */
export interface PublicAppConfig extends Omit<AppConfig, 'db' | 'adminPinHash'> {
  db: Omit<DbConfig, 'password'> & { hasPassword: boolean }
  hasAdminPin: boolean
}

/**
 * Dikirim dari Setup. Password kosong = pakai password yang sudah tersimpan.
 * adminPin: undefined/'' = tidak diubah, string = PIN baru; clearAdminPin = hapus PIN.
 */
export interface SaveConfigInput extends Omit<AppConfig, 'adminPinHash'> {
  adminPin?: string
  clearAdminPin?: boolean
}

/** Isi struk antrean. */
export interface TicketPrintJob {
  orgName: string
  orgSubtitle: string
  /** Data URL logo CU (dicetak hitam-putih di atas struk); null = tanpa logo. */
  logo?: string | null
  code: string
  serviceName: string
  /** Waktu tiket dibuat (ISO). */
  createdAt: string
  /** Jumlah orang menunggu di depan pemegang tiket. */
  ahead: number
}

export interface PrinterInfo {
  name: string
  displayName: string
}

export interface CounterOption {
  id: number
  name: string
  serviceName: string
  prefix: string
}

export interface ProbeResult {
  ok: boolean
  message: string
  serverVersion?: string
  counters: CounterOption[]
}

export interface DbStatus {
  /** Pool siap dan koneksi realtime (LISTEN) aktif. */
  connected: boolean
  /** Terputus dan sedang menunggu percobaan sambung ulang berikutnya. */
  reconnecting: boolean
  /** Percobaan sambung ulang ke-N sejak terakhir terhubung (0 saat terhubung). */
  attempt: number
  message: string
  appliedMigrations: string[]
}

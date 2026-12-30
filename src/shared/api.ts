import type {
  CounterOption,
  DbConfig,
  DbStatus,
  PaperWidth,
  PrinterConfig,
  PrinterInfo,
  ProbeResult,
  PublicAppConfig,
  SaveConfigInput,
  TicketPrintJob
} from './types'
import type { CounterAdmin, CounterInput, ServiceAdmin, ServiceInput } from './admin'
import type { BrandingInput } from './branding'
import type { Report, ReportRange } from './report'
import type { Operator, OperatorStatus, UserAdmin, UserInput } from './users'
import type { UpdateStatus } from './update'
import type { BackupSummary } from './backup'
import type { Branding, QueueEvent, QueueSnapshot, ServiceInfo, Ticket } from './queue'

// Nama channel IPC antara main dan preload.
export const IPC = {
  configGet: 'config:get',
  configSave: 'config:save',
  dbProbe: 'db:probe',
  dbStatus: 'db:status',
  dbCounters: 'db:counters',
  appOpenSetup: 'app:open-setup',
  appInfo: 'app:info',
  evDbStatus: 'event:db-status',
  evQueue: 'event:queue',
  evSettings: 'event:settings',
  evUpdate: 'event:update',
  updateStatus: 'update:status',
  updateCheck: 'update:check',
  updateInstall: 'update:install',
  brandingGet: 'branding:get',
  brandingLogo: 'branding:logo',
  brandingSave: 'branding:save',
  adminServices: 'admin:services',
  adminCounters: 'admin:counters',
  adminSaveService: 'admin:save-service',
  adminMoveService: 'admin:move-service',
  adminSaveCounter: 'admin:save-counter',
  adminUsers: 'admin:users',
  adminSaveUser: 'admin:save-user',
  operatorStatus: 'operator:status',
  operatorLogin: 'operator:login',
  operatorLogout: 'operator:logout',
  adminBackups: 'admin:backups',
  adminBackupNow: 'admin:backup-now',
  adminRestore: 'admin:restore',
  adminReport: 'admin:report',
  adminExportCsv: 'admin:export-csv',
  adminResetToday: 'admin:reset-today',
  queueServices: 'queue:services',
  queueSnapshot: 'queue:snapshot',
  queueSkipped: 'queue:skipped',
  queueTake: 'queue:take',
  queueCallNext: 'queue:call-next',
  queueCallTicket: 'queue:call-ticket',
  queueRecall: 'queue:recall',
  queueServe: 'queue:serve',
  queueFinish: 'queue:finish',
  queueSkip: 'queue:skip',
  mediaList: 'media:list',
  mediaOpenFolder: 'media:open-folder',
  audioStatus: 'audio:status',
  audioOpenFolder: 'audio:open-folder',
  backgroundGet: 'background:get',
  backgroundChoose: 'background:choose',
  backgroundClear: 'background:clear',
  appUnlockSetup: 'app:unlock-setup',
  appQuit: 'app:quit',
  evSetupRequested: 'event:setup-requested',
  printPrinters: 'print:printers',
  printTicket: 'print:ticket',
  printTest: 'print:test',
  printReady: 'print:ready',
  printRender: 'print:render',
  printRendered: 'print:rendered'
} as const

export type PrintOutcome = 'printed' | 'pdf' | 'disabled'

export interface AudioFileStatus {
  key: string
  /** Yang harus diucapkan dalam rekaman. */
  say: string
  /** custom = rekaman sendiri, bundled = suara bawaan aplikasi. */
  source: 'custom' | 'bundled' | 'missing'
  /** Rekaman bilangan utuh 12–99: boleh tidak ada (dirangkai dari kata). */
  optional: boolean
}

/** URL file suara per kata (dilayani main process). */
export const audioUrl = (key: string): string => `antrian-media://audio/${key}`

export interface MediaItem {
  name: string
  kind: 'image' | 'video'
  /** URL antrian-media:// yang bisa langsung dipakai di <img>/<video>. */
  url: string
}

/** Hasil IPC antrian: error dikirim sebagai data agar pesannya utuh sampai ke operator. */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }

export interface AppInfo {
  version: string
  isPackaged: boolean
  hostname: string
  /** Alamat IPv4 LAN PC ini, untuk diisi di PC lain bila PC ini jadi server. */
  ipAddresses: string[]
}

/** API yang diekspos preload ke renderer sebagai `window.api`. */
export interface AntrianApi {
  config: {
    get(): Promise<PublicAppConfig>
    /** Simpan konfigurasi lalu buka ulang jendela sesuai peran baru. */
    save(input: SaveConfigInput): Promise<void>
  }
  db: {
    /**
     * Tes koneksi + jalankan migrasi pada DB yang diisi di form Setup.
     * `asServer`: nyalakan dulu server bawaan di PC ini lalu konek ke 127.0.0.1.
     */
    probe(db: DbConfig, asServer: boolean): Promise<ProbeResult>
    status(): Promise<DbStatus>
    counters(): Promise<CounterOption[]>
    onStatus(cb: (status: DbStatus) => void): () => void
  }
  app: {
    info(): Promise<AppInfo>
    /** Buka Setup; 'pin-required' bila PC ini memakai PIN admin (tampilkan dialog PIN). */
    openSetup(): Promise<'opened' | 'pin-required'>
    /** Buka Setup dengan PIN. 'locked' = terlalu banyak salah, coba lagi 1 menit lagi. */
    unlockSetup(pin: string): Promise<'ok' | 'wrong' | 'locked'>
    /** Keluar aplikasi (dari Setup). */
    quit(): Promise<void>
    /** Shortcut Ctrl+Shift+F12 ditekan dan PIN dibutuhkan. */
    onSetupRequested(cb: () => void): () => void
  }
  print: {
    printers(): Promise<PrinterInfo[]>
    /** Cetak struk dengan printer PC ini. Gagal → Error berisi pesan untuk anggota/petugas. */
    ticket(job: TicketPrintJob): Promise<PrintOutcome>
    /** Cetak struk contoh dengan pengaturan dari form Setup (belum disimpan). */
    test(job: TicketPrintJob, printer: PrinterConfig): Promise<PrintOutcome>
    // --- dipakai jendela template struk (#/print) ---
    ready(): void
    onRender(cb: (id: number, job: TicketPrintJob, paperWidth: PaperWidth) => void): () => void
    rendered(id: number, heightPx: number): void
  }
  /** Media promo lokal di folder C:\ProgramData\AntrianCU\media PC ini. */
  media: {
    list(): Promise<MediaItem[]>
    /** Buka folder media di Explorer; mengembalikan path-nya. */
    openFolder(): Promise<string>
  }
  /** Identitas CU di database (berlaku semua PC). Gagal → Error berisi pesan. */
  branding: {
    get(): Promise<Branding>
    /** Data URL PNG logo, null bila belum diatur. */
    logo(): Promise<string | null>
    save(input: BrandingInput): Promise<Branding>
    /** Nama/logo diubah dari PC mana pun. */
    onChanged(cb: () => void): () => void
  }
  /** Kelola layanan & loket (peran ADMIN, berlaku semua PC). Gagal → Error berisi pesan. */
  admin: {
    /** Semua layanan, termasuk yang nonaktif. */
    services(): Promise<ServiceAdmin[]>
    /** Semua loket, termasuk yang nonaktif. */
    counters(): Promise<CounterAdmin[]>
    saveService(input: ServiceInput): Promise<ServiceAdmin[]>
    /** Geser urutan tampil layanan: -1 = naik, 1 = turun. */
    moveService(id: number, direction: -1 | 1): Promise<ServiceAdmin[]>
    saveCounter(input: CounterInput): Promise<CounterAdmin[]>
    /** Akun petugas (aktif maupun nonaktif). */
    users(): Promise<UserAdmin[]>
    saveUser(input: UserInput): Promise<UserAdmin[]>
    /** Backup yang tersimpan di PC ini. */
    backups(): Promise<BackupSummary>
    /** Buat backup sekarang di PC ini (bisa dari PC Admin mana pun = salinan di luar server). */
    backupNow(): Promise<BackupSummary>
    /** Pulihkan SEMUA data dari backup; `confirm` harus 'PULIHKAN'. Backup pengaman dibuat dulu. */
    restore(name: string, confirm: string): Promise<BackupSummary>
    /** Laporan ringkas per layanan & loket untuk rentang tanggal. */
    report(range: ReportRange): Promise<Report>
    /** Rincian tiket dalam CSV (teks siap disimpan sebagai file). */
    exportCsv(range: ReportRange): Promise<string>
    /** Tutup semua tiket hari ini yang belum selesai; mengembalikan jumlahnya. */
    resetToday(): Promise<number>
  }
  /** Gambar latar layar depan (satu file di folder data PC ini). */
  background: {
    /** URL gambar latar, null bila belum diatur. */
    get(): Promise<string | null>
    /** Buka dialog pilih gambar; null bila dibatalkan. Gagal → Error. */
    choose(): Promise<string | null>
    clear(): Promise<void>
  }
  /** File suara panggilan per kata. */
  audio: {
    status(): Promise<AudioFileStatus[]>
    /** Buka folder rekaman sendiri (berisi DAFTAR-FILE.txt); mengembalikan path-nya. */
    openFolder(): Promise<string>
  }
  /** Pembaruan aplikasi dari PC server di LAN. */
  update: {
    status(): Promise<UpdateStatus>
    /** Cari pembaruan sekarang. */
    check(): Promise<UpdateStatus>
    /** Pasang pembaruan yang sudah diunduh dan mulai ulang aplikasi. Gagal → Error. */
    install(): Promise<void>
    onStatus(cb: (status: UpdateStatus) => void): () => void
  }
  /** Login petugas di PC pemanggil. Gagal → Error berisi pesan. */
  operator: {
    status(): Promise<OperatorStatus>
    login(username: string, password: string): Promise<Operator>
    logout(): Promise<void>
  }
  /** Gagal → Promise ditolak dengan Error berisi pesan untuk operator. */
  queue: {
    services(): Promise<ServiceInfo[]>
    snapshot(): Promise<QueueSnapshot>
    /** Tiket yang dilewati hari ini di layanan loket ini. Peran CALLER. */
    skipped(): Promise<Ticket[]>
    /** Ambil nomor baru. Peran DISPLAY / ADMIN. */
    take(serviceId: number): Promise<QueueEvent>
    /** Aksi loket (peran CALLER); loket diambil dari konfigurasi PC ini. */
    callNext(): Promise<QueueEvent | null>
    callTicket(ticketId: number): Promise<QueueEvent>
    recall(): Promise<QueueEvent>
    startServing(): Promise<QueueEvent>
    finish(): Promise<QueueEvent>
    skip(): Promise<QueueEvent>
    /** Event realtime dari semua PC (LISTEN queue_events). Mengembalikan fungsi berhenti. */
    onEvent(cb: (event: QueueEvent) => void): () => void
  }
}

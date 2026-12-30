// Backup data antrean (JSON terkompres) — pengganti pg_dump yang tidak ikut paket PostgreSQL bawaan.

export interface BackupInfo {
  /** Nama file di folder backup PC ini. */
  name: string
  size: number
  /** ISO 8601. */
  createdAt: string
  /** Dibuat otomatis sebelum pemulihan (jaring pengaman). */
  beforeRestore: boolean
}

export interface BackupSummary {
  list: BackupInfo[]
  /** Folder backup di PC ini. */
  dir: string
}

/** Jumlah backup terbaru yang disimpan. */
export const BACKUP_KEEP = 14

/** Nama file yang sah; mencegah path liar masuk lewat IPC. */
export const BACKUP_NAME = /^antrian-\d{8}-\d{6}(-sebelum-pulih)?\.json\.gz$/

/** Kata yang harus diketik admin untuk memulihkan (menimpa SEMUA data). */
export const RESTORE_CONFIRM_WORD = 'PULIHKAN'

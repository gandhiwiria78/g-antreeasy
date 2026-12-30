import { app } from 'electron'
import { join } from 'node:path'

/**
 * Folder data bersama aplikasi di PC ini. Windows: C:\ProgramData\AntrianCU
 * (tidak ikut terhapus saat uninstall). ANTRIAN_DATA_DIR menimpanya untuk pengujian.
 */
export function dataDir(): string {
  if (process.env['ANTRIAN_DATA_DIR']) return process.env['ANTRIAN_DATA_DIR']
  return join(process.env['ProgramData'] ?? app.getPath('userData'), 'AntrianCU')
}

/** Gambar & video promo untuk layar display. */
export function mediaDir(): string {
  return join(dataDir(), 'media')
}

/** Backup data antrean di PC ini (tidak ikut terhapus saat uninstall). */
export function backupDir(): string {
  return join(dataDir(), 'backup')
}

/** Folder pembaruan yang disajikan PC server ke PC lain (latest.yml + installer). */
export function updatesDir(): string {
  return join(dataDir(), 'updates')
}

/** Rekaman suara panggilan buatan sendiri (menimpa suara bawaan). */
export function audioDir(): string {
  return join(dataDir(), 'audio')
}

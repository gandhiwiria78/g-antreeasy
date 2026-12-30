// Pembaruan otomatis dari PC server di LAN. Unduh di latar belakang; dipasang saat aplikasi ditutup
// (akhir hari) atau lewat tombol "Pasang sekarang" di Setup — tidak pernah memutus layanan sendiri.
import { app, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import { IPC } from '@shared/api'
import type { AppConfig } from '@shared/types'
import { feedUrlFor, UPDATE_PORT, type UpdateStatus } from '@shared/update'
import { updatesDir } from './paths'
import { isUpdateServerRunning, startUpdateServer, stopUpdateServer } from './updateServer'

const CHECK_FIRST_MS = 30_000
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000

let status: UpdateStatus = {
  state: 'idle',
  current: '',
  next: null,
  percent: null,
  message: null,
  feedUrl: null,
  serving: false
}
let timer: ReturnType<typeof setTimeout> | null = null
let wired = false

function set(patch: Partial<UpdateStatus>): void {
  status = { ...status, ...patch, current: app.getVersion(), serving: isUpdateServerRunning() }
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.evUpdate, status)
}

export function getUpdateStatus(): UpdateStatus {
  return { ...status, current: app.getVersion(), serving: isUpdateServerRunning() }
}

function wire(): void {
  if (wired) return
  wired = true
  autoUpdater.autoDownload = true
  // Dipasang saat aplikasi ditutup; layar yang sedang dipakai tidak tiba-tiba mati.
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowDowngrade = false
  autoUpdater.on('checking-for-update', () => set({ state: 'checking', message: null }))
  autoUpdater.on('update-not-available', () => set({ state: 'none', next: null, percent: null, message: null }))
  autoUpdater.on('update-available', (info) => set({ state: 'downloading', next: info.version, percent: 0 }))
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info) => set({ state: 'downloaded', next: info.version, percent: 100 }))
  autoUpdater.on('error', (err) => set({ state: 'error', message: describe(err) }))
}

function describe(err: unknown): string {
  const msg = (err as Error)?.message ?? String(err)
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EHOSTUNREACH|net::ERR/i.test(msg)) {
    return 'Server pembaruan tidak terjangkau. Pastikan PC server menyala dan aplikasi di PC server terbuka.'
  }
  if (/404|latest\.yml/i.test(msg)) return 'Belum ada pembaruan di server (latest.yml tidak ditemukan).'
  return msg.split('\n')[0]
}

/** Dipanggil setiap konfigurasi berubah: sesuaikan server pembaruan dan alamat pencarian. */
export async function setupUpdates(config: AppConfig): Promise<void> {
  if (timer) clearTimeout(timer)
  timer = null

  if (config.server.enabled) await startUpdateServer(updatesDir(), UPDATE_PORT)
  else await stopUpdateServer()

  if (!app.isPackaged) {
    set({ state: 'disabled', message: 'Pembaruan otomatis hanya aktif di aplikasi yang sudah dipasang.', feedUrl: null })
    return
  }
  const feedUrl = feedUrlFor(config.db.host)
  wire()
  // Build 32-bit memakai saluran sendiri (ia32.yml) agar tidak mengunduh installer 64-bit.
  autoUpdater.setFeedURL({ provider: 'generic', url: feedUrl, channel: process.arch === 'ia32' ? 'ia32' : 'latest' })
  if (status.state === 'disabled') set({ state: 'idle', message: null })
  set({ feedUrl })

  const loop = (): void => {
    void checkForUpdates()
    timer = setTimeout(loop, CHECK_EVERY_MS)
  }
  timer = setTimeout(loop, CHECK_FIRST_MS)
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!app.isPackaged || !status.feedUrl) return getUpdateStatus()
  // Sudah mengunduh / sedang mengunduh: jangan ulangi.
  if (status.state === 'checking' || status.state === 'downloading' || status.state === 'downloaded') return getUpdateStatus()
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    set({ state: 'error', message: describe(err) })
  }
  return getUpdateStatus()
}

/** Pasang pembaruan yang sudah diunduh dan mulai ulang aplikasi. */
export function installUpdate(): void {
  if (status.state !== 'downloaded') throw new Error('Belum ada pembaruan yang siap dipasang.')
  // Penutupan lewat before-quit sudah mematikan PostgreSQL bawaan dengan bersih.
  autoUpdater.quitAndInstall(true, true)
}

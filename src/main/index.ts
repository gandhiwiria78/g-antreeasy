import { app, BrowserWindow, dialog } from 'electron'
import { electronApp } from '@electron-toolkit/utils'
import { IPC } from '@shared/api'
import type { AppConfig } from '@shared/types'
import { isConfigured, loadConfig, verifyAdminPin } from './config'
import { connectDb, disconnectDb, getDbStatus, stopServer } from './db'
import { registerIpc } from './ipc'
import { handleMediaProtocol, registerMediaScheme } from './media'
import { closePrintWindow } from './print'
import { startBackupSchedule } from './backup'
import { getPool } from './db/pool'
import { backupDir } from './paths'
import { stopUpdateServer } from './updateServer'
import { setupUpdates } from './updater'
import { createRoleWindow, routeFor, type Route } from './windows'

let mainWindow: BrowserWindow | null = null
let currentRoute: Route | null = null
let shuttingDown = false

function openWindow(route: Route): void {
  // Ukuran & mode jendela berbeda per peran, jadi ganti jendela bila rute berubah.
  if (mainWindow && !mainWindow.isDestroyed() && currentRoute === route) {
    mainWindow.focus()
    return
  }
  const old = mainWindow
  currentRoute = route
  const win = createRoleWindow(route, requestSetup)
  mainWindow = win
  win.on('close', (event) => guardClose(event))
  win.on('closed', () => {
    // Jendela utama ditutup (bukan diganti) → keluar, termasuk jendela cetak tersembunyi.
    if (mainWindow === win) {
      mainWindow = null
      closePrintWindow()
      app.quit()
    }
  })
  if (old && !old.isDestroyed()) old.destroy()
}

/**
 * Menutup PC server memutus semua loket; menutup layar depan menghentikan ambil tiket.
 * Minta konfirmasi agar tidak tertutup karena salah pencet (Alt+F4 / tombol X).
 */
function guardClose(event: Electron.Event): void {
  const config = loadConfig()
  const isServer = config.server.enabled
  if (shuttingDown || !(isServer || config.role === 'DISPLAY')) return
  event.preventDefault()
  const choice = dialog.showMessageBoxSync(mainWindow!, {
    type: 'warning',
    buttons: ['Batal', 'Tutup aplikasi'],
    defaultId: 0,
    cancelId: 0,
    title: 'Tutup aplikasi antrean?',
    message: 'Tutup aplikasi antrean?',
    detail: isServer
      ? 'PC ini adalah server database. Semua PC Kasir/CS akan terputus sampai aplikasi di PC ini dibuka lagi.'
      : 'Layar depan berhenti menampilkan panggilan dan anggota tidak bisa mengambil nomor.'
  })
  if (choice === 1) app.quit()
}

function openSetup(): void {
  openWindow('setup')
}

/** Dari layar peran: buka Setup langsung, atau minta PIN admin bila diatur. */
function requestSetup(): 'opened' | 'pin-required' {
  if (currentRoute === 'setup' || !loadConfig().adminPinHash) {
    openSetup()
    return 'opened'
  }
  mainWindow?.webContents.send(IPC.evSetupRequested)
  return 'pin-required'
}

// Batasi tebakan PIN di layar publik: 5 kali salah → terkunci 1 menit.
const PIN_MAX_FAILS = 5
const PIN_LOCK_MS = 60_000
let pinFails = 0
let pinLockedUntil = 0

function unlockSetup(pin: string): 'ok' | 'wrong' | 'locked' {
  if (Date.now() < pinLockedUntil) return 'locked'
  if (!verifyAdminPin(pin)) {
    if (++pinFails >= PIN_MAX_FAILS) {
      pinFails = 0
      pinLockedUntil = Date.now() + PIN_LOCK_MS
      return 'locked'
    }
    return 'wrong'
  }
  pinFails = 0
  openSetup()
  return 'ok'
}

function applyAutoStart(config: AppConfig): void {
  // Di mode development path-nya electron.exe, bukan aplikasi — jangan didaftarkan.
  if (!app.isPackaged) return
  app.setLoginItemSettings({ openAtLogin: isConfigured(config) && config.autoStart })
}

async function bootstrap(): Promise<void> {
  const config = loadConfig()
  applyAutoStart(config)
  void setupUpdates(config).catch((err) => console.error('[update]', err))
  // Jendela tampil segera; koneksi berjalan di latar dan statusnya dikirim ke layar.
  openWindow(routeFor(config))
  if (isConfigured(config)) void connectDb(config)
}

registerMediaScheme()

// Satu PC cukup satu instance (mencegah kiosk terbuka dua kali).
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    electronApp.setAppUserModelId('id.cu.antrian')
    handleMediaProtocol()
    registerIpc({ onConfigSaved: bootstrap, requestSetup, unlockSetup })
    startBackupSchedule(
      () => ({ enabled: loadConfig().server.enabled, connected: getDbStatus().connected, pool: getPool }),
      backupDir()
    )
    await bootstrap()
  })

  app.on('window-all-closed', () => app.quit())

  // Tutup koneksi dan matikan server database bawaan dengan bersih sebelum keluar.
  app.on('before-quit', (event) => {
    if (shuttingDown) return
    event.preventDefault()
    shuttingDown = true
    closePrintWindow()
    void stopUpdateServer()
    disconnectDb()
      .then(() => stopServer())
      .catch((err) => console.error('[server] gagal mematikan PostgreSQL:', err))
      .finally(() => app.quit())
  })
}

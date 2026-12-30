import { app, BrowserWindow, ipcMain } from 'electron'
import { hostname, networkInterfaces } from 'node:os'
import { IPC, type AppInfo, type IpcResult } from '@shared/api'
import type { DbConfig, PrinterConfig, SaveConfigInput, TicketPrintJob } from '@shared/types'
import { loadConfig, saveConfig, toPublicConfig } from './config'
import { currentCounters, getDbStatus, probeDb } from './db'
import {
  audioStatus,
  backgroundUrl,
  chooseBackground,
  clearBackground,
  listMedia,
  openAudioFolder,
  openMediaFolder
} from './media'
import { listPrinters, PrintError, printTicket } from './print'
import { BrandingError, getBranding, getLogo, saveBranding } from './branding'
import { getPool } from './db/pool'
import type { BrandingInput } from '@shared/branding'
import type { CounterInput, ServiceInput } from '@shared/admin'
import type { ReportRange } from '@shared/report'
import { exportTicketsCsv, getReport, resetToday } from './report'
import type { UserInput } from '@shared/users'
import { listUsers, saveUser } from './users'
import { RESTORE_CONFIRM_WORD, type BackupSummary } from '@shared/backup'
import { createBackup, listBackups, restoreBackup } from './backup'
import { backupDir } from './paths'
import { checkForUpdates, getUpdateStatus, installUpdate } from './updater'
import { registerQueueIpc } from './queue/ipc'
import { AdminError, listCountersAdmin, listServicesAdmin, moveService, saveCounter, saveService } from './admin'

interface IpcHooks {
  /** Dipanggil setelah konfigurasi disimpan: sambung ulang DB dan buka jendela sesuai peran. */
  onConfigSaved(): Promise<void>
  requestSetup(): 'opened' | 'pin-required'
  unlockSetup(pin: string): 'ok' | 'wrong' | 'locked'
}

function result<A extends unknown[], T>(fn: (...args: A) => Promise<T>) {
  return async (_e: Electron.IpcMainInvokeEvent, ...args: A): Promise<IpcResult<T>> => {
    try {
      return { ok: true, data: await fn(...args) }
    } catch (err) {
      if (!(err instanceof PrintError || err instanceof BrandingError || err instanceof AdminError)) {
        console.error('[ipc]', err)
      }
      return { ok: false, error: (err as Error).message }
    }
  }
}

export function registerIpc(hooks: IpcHooks): void {
  ipcMain.handle(IPC.configGet, () => toPublicConfig(loadConfig()))

  ipcMain.handle(IPC.configSave, async (_e, input: SaveConfigInput) => {
    saveConfig(input)
    await hooks.onConfigSaved()
  })

  // Form Setup tidak mengirim ulang password yang tersimpan; isi dari config bila kosong.
  ipcMain.handle(IPC.dbProbe, (_e, db: DbConfig, asServer: boolean) =>
    probeDb({ ...db, password: db.password || loadConfig().db.password }, asServer)
  )

  ipcMain.handle(IPC.dbStatus, () => getDbStatus())
  ipcMain.handle(IPC.dbCounters, () => currentCounters())

  registerQueueIpc()

  ipcMain.handle(IPC.mediaList, () => listMedia())
  ipcMain.handle(IPC.mediaOpenFolder, () => openMediaFolder())
  ipcMain.handle(IPC.brandingGet, result(async () => getBranding(getPool())))
  ipcMain.handle(IPC.brandingLogo, result(async () => getLogo(getPool())))
  ipcMain.handle(
    IPC.brandingSave,
    result(async (input: BrandingInput) => {
      if (!getDbStatus().connected) throw new BrandingError('Belum terhubung ke server database.')
      return saveBranding(getPool(), input)
    })
  )

  // Kelola layanan & loket: hanya PC berperan Admin.
  const adminPool = (): ReturnType<typeof getPool> => {
    if (loadConfig().role !== 'ADMIN') throw new AdminError('Kelola layanan & loket hanya dari PC Admin.')
    if (!getDbStatus().connected) throw new AdminError('Belum terhubung ke server database.')
    return getPool()
  }
  ipcMain.handle(IPC.adminServices, result(async () => listServicesAdmin(adminPool())))
  ipcMain.handle(IPC.adminCounters, result(async () => listCountersAdmin(adminPool())))
  ipcMain.handle(IPC.adminSaveService, result(async (input: ServiceInput) => saveService(adminPool(), input)))
  ipcMain.handle(
    IPC.adminMoveService,
    result(async (id: number, direction: -1 | 1) => moveService(adminPool(), id, direction === -1 ? -1 : 1))
  )
  ipcMain.handle(IPC.adminSaveCounter, result(async (input: CounterInput) => saveCounter(adminPool(), input)))
  ipcMain.handle(IPC.adminUsers, result(async () => listUsers(adminPool())))
  ipcMain.handle(IPC.adminSaveUser, result(async (input: UserInput) => saveUser(adminPool(), input)))
  const backupSummary = (): BackupSummary => ({ list: listBackups(backupDir()), dir: backupDir() })
  ipcMain.handle(IPC.adminBackups, result(async () => backupSummary()))
  ipcMain.handle(
    IPC.adminBackupNow,
    result(async () => {
      await createBackup(adminPool(), backupDir())
      return backupSummary()
    })
  )
  ipcMain.handle(
    IPC.adminRestore,
    result(async (name: string, confirm: string) => {
      if (confirm !== RESTORE_CONFIRM_WORD) throw new AdminError(`Ketik ${RESTORE_CONFIRM_WORD} untuk memulihkan.`)
      await restoreBackup(adminPool(), backupDir(), String(name))
      return backupSummary()
    })
  )
  ipcMain.handle(IPC.adminReport, result(async (range: ReportRange) => getReport(adminPool(), range)))
  ipcMain.handle(IPC.adminExportCsv, result(async (range: ReportRange) => exportTicketsCsv(adminPool(), range)))
  ipcMain.handle(IPC.adminResetToday, result(async () => resetToday(adminPool())))

  ipcMain.handle(IPC.backgroundGet, () => backgroundUrl())
  ipcMain.handle(IPC.backgroundChoose, async (e): Promise<IpcResult<string | null>> => {
    try {
      return { ok: true, data: await chooseBackground(BrowserWindow.fromWebContents(e.sender)) }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  ipcMain.handle(IPC.backgroundClear, () => clearBackground())
  ipcMain.handle(IPC.audioStatus, () => audioStatus())
  ipcMain.handle(IPC.audioOpenFolder, () => openAudioFolder())

  ipcMain.handle(IPC.printPrinters, (e) => listPrinters(e.sender))
  ipcMain.handle(
    IPC.printTicket,
    result(async (job: TicketPrintJob) => printTicket(job, loadConfig().printer))
  )
  ipcMain.handle(
    IPC.printTest,
    result(async (job: TicketPrintJob, printer: PrinterConfig) => {
      if (!printer.name && !process.env['ANTRIAN_PRINT_PDF_DIR']) throw new PrintError('Pilih printer dulu.')
      return printTicket(job, printer)
    })
  )

  ipcMain.handle(IPC.updateStatus, () => getUpdateStatus())
  ipcMain.handle(IPC.updateCheck, () => checkForUpdates())
  ipcMain.handle(IPC.updateInstall, result(async () => installUpdate()))

  ipcMain.handle(IPC.appOpenSetup,() => hooks.requestSetup())
  ipcMain.handle(IPC.appUnlockSetup, (_e, pin: string) => hooks.unlockSetup(String(pin)))
  ipcMain.handle(IPC.appQuit, () => app.quit())
  ipcMain.handle(
    IPC.appInfo,
    (): AppInfo => ({
      version: app.getVersion(),
      isPackaged: app.isPackaged,
      hostname: hostname(),
      ipAddresses: lanAddresses()
    })
  )
}

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a!.address)
}

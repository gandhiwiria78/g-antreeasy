import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type AntrianApi, type IpcResult } from '@shared/api'
import type { QueueEvent } from '@shared/queue'
import type { UpdateStatus } from '@shared/update'
import type { DbStatus, PaperWidth, TicketPrintJob } from '@shared/types'

function subscribe<A extends unknown[]>(channel: string, cb: (...args: A) => void): () => void {
  const listener = (_e: IpcRendererEvent, ...args: unknown[]): void => cb(...(args as A))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: AntrianApi = {
  config: {
    get: () => ipcRenderer.invoke(IPC.configGet),
    save: (input) => ipcRenderer.invoke(IPC.configSave, input)
  },
  db: {
    probe: (db, asServer) => ipcRenderer.invoke(IPC.dbProbe, db, asServer),
    status: () => ipcRenderer.invoke(IPC.dbStatus),
    counters: () => ipcRenderer.invoke(IPC.dbCounters),
    onStatus: (cb) => subscribe<[DbStatus]>(IPC.evDbStatus, cb)
  },
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo),
    openSetup: () => ipcRenderer.invoke(IPC.appOpenSetup),
    unlockSetup: (pin) => ipcRenderer.invoke(IPC.appUnlockSetup, pin),
    quit: () => ipcRenderer.invoke(IPC.appQuit),
    onSetupRequested: (cb) => subscribe<[]>(IPC.evSetupRequested, cb)
  },
  print: {
    printers: () => ipcRenderer.invoke(IPC.printPrinters),
    ticket: (job) => invokeResult(IPC.printTicket, job),
    test: (job, printer) => invokeResult(IPC.printTest, job, printer),
    ready: () => ipcRenderer.send(IPC.printReady),
    onRender: (cb) => subscribe<[number, TicketPrintJob, PaperWidth]>(IPC.printRender, cb),
    rendered: (id, heightPx) => ipcRenderer.send(IPC.printRendered, id, heightPx)
  },
  media: {
    list: () => ipcRenderer.invoke(IPC.mediaList),
    openFolder: () => ipcRenderer.invoke(IPC.mediaOpenFolder)
  },
  branding: {
    get: () => invokeResult(IPC.brandingGet),
    logo: () => invokeResult(IPC.brandingLogo),
    save: (input) => invokeResult(IPC.brandingSave, input),
    onChanged: (cb) => subscribe<[]>(IPC.evSettings, cb)
  },
  admin: {
    services: () => invokeResult(IPC.adminServices),
    counters: () => invokeResult(IPC.adminCounters),
    saveService: (input) => invokeResult(IPC.adminSaveService, input),
    moveService: (id, direction) => invokeResult(IPC.adminMoveService, id, direction),
    saveCounter: (input) => invokeResult(IPC.adminSaveCounter, input),
    users: () => invokeResult(IPC.adminUsers),
    saveUser: (input) => invokeResult(IPC.adminSaveUser, input),
    backups: () => invokeResult(IPC.adminBackups),
    backupNow: () => invokeResult(IPC.adminBackupNow),
    restore: (name, confirm) => invokeResult(IPC.adminRestore, name, confirm),
    report: (range) => invokeResult(IPC.adminReport, range),
    exportCsv: (range) => invokeResult(IPC.adminExportCsv, range),
    resetToday: () => invokeResult(IPC.adminResetToday)
  },
  background: {
    get: () => ipcRenderer.invoke(IPC.backgroundGet),
    choose: () => invokeResult(IPC.backgroundChoose),
    clear: () => ipcRenderer.invoke(IPC.backgroundClear)
  },
  audio: {
    status: () => ipcRenderer.invoke(IPC.audioStatus),
    openFolder: () => ipcRenderer.invoke(IPC.audioOpenFolder)
  },
  update: {
    status: () => ipcRenderer.invoke(IPC.updateStatus),
    check: () => ipcRenderer.invoke(IPC.updateCheck),
    install: () => invokeResult(IPC.updateInstall),
    onStatus: (cb) => subscribe<[UpdateStatus]>(IPC.evUpdate, cb)
  },
  operator: {
    status: () => invokeResult(IPC.operatorStatus),
    login: (username, password) => invokeResult(IPC.operatorLogin, username, password),
    logout: () => invokeResult(IPC.operatorLogout)
  },
  queue: {
    services: () => invokeResult(IPC.queueServices),
    snapshot: () => invokeResult(IPC.queueSnapshot),
    skipped: () => invokeResult(IPC.queueSkipped),
    take: (serviceId) => invokeResult(IPC.queueTake, serviceId),
    callNext: () => invokeResult(IPC.queueCallNext),
    callTicket: (ticketId) => invokeResult(IPC.queueCallTicket, ticketId),
    recall: () => invokeResult(IPC.queueRecall),
    startServing: () => invokeResult(IPC.queueServe),
    finish: () => invokeResult(IPC.queueFinish),
    skip: () => invokeResult(IPC.queueSkip),
    onEvent: (cb) => subscribe<[QueueEvent]>(IPC.evQueue, cb)
  }
}

async function invokeResult<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result: IpcResult<T> = await ipcRenderer.invoke(channel, ...args)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

contextBridge.exposeInMainWorld('api', api)

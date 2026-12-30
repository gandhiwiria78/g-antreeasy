// Cetak struk antrean ke printer thermal lewat driver Windows (webContents.print silent).
// Satu jendela tersembunyi (#/print) dipakai ulang: main mengirim isi struk, renderer
// menggambar lalu melaporkan tinggi struk, main mencetak dengan panjang kertas sepas isi
// (printer roll tidak membuang kertas kosong).
//
// Pengujian tanpa printer: set ANTRIAN_PRINT_PDF_DIR → struk ditulis ke file PDF di folder itu.
import { BrowserWindow, ipcMain, type WebContents } from 'electron'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { IPC } from '@shared/api'
import type { PaperWidth, PrinterConfig, PrinterInfo, TicketPrintJob } from '@shared/types'
import { loadRoute } from './windows'

const MICRONS_PER_PX = 25_400 / 96

export class PrintError extends Error {}

let printWin: BrowserWindow | null = null
let ready: Promise<void> | null = null
let seq = 0
const pending = new Map<number, (heightPx: number) => void>()

ipcMain.on(IPC.printRendered, (_e, id: number, heightPx: number) => {
  pending.get(id)?.(heightPx)
  pending.delete(id)
})

function ensureWindow(): Promise<BrowserWindow> {
  if (printWin && !printWin.isDestroyed() && ready) return ready.then(() => printWin!)
  const win = new BrowserWindow({
    show: false,
    width: 420,
    height: 1400,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  printWin = win
  ready = new Promise<void>((resolve, reject) => {
    const onReady = (e: Electron.IpcMainEvent): void => {
      if (e.sender !== win.webContents) return
      ipcMain.off(IPC.printReady, onReady)
      resolve()
    }
    ipcMain.on(IPC.printReady, onReady)
    win.webContents.once('did-fail-load', (_e, _code, desc) => reject(new PrintError(`Template struk gagal dimuat: ${desc}`)))
  })
  win.on('closed', () => {
    if (printWin === win) {
      printWin = null
      ready = null
    }
  })
  loadRoute(win, 'print')
  return ready.then(() => win)
}

function render(wc: WebContents, job: TicketPrintJob, paperWidth: PaperWidth): Promise<number> {
  const id = ++seq
  return new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new PrintError('Template struk tidak merespons.'))
    }, 5000)
    pending.set(id, (h) => {
      clearTimeout(timer)
      resolve(h)
    })
    wc.send(IPC.printRender, id, job, paperWidth)
  })
}

export async function listPrinters(wc: WebContents): Promise<PrinterInfo[]> {
  const printers = await wc.getPrintersAsync()
  return printers.map((p) => ({ name: p.name, displayName: p.displayName || p.name }))
}

/** Cetak satu struk. Tidak melakukan apa pun bila printer belum dipilih (name null). */
export async function printTicket(job: TicketPrintJob, printer: PrinterConfig): Promise<'printed' | 'pdf' | 'disabled'> {
  const pdfDir = process.env['ANTRIAN_PRINT_PDF_DIR']
  if (!printer.name && !pdfDir) return 'disabled'

  const win = await ensureWindow()
  const heightPx = await render(win.webContents, job, printer.paperWidth)
  const pageSize = { width: printer.paperWidth * 1000, height: Math.max(Math.ceil(heightPx * MICRONS_PER_PX), 20_000) }

  if (pdfDir) {
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      pageSize: { width: pageSize.width / 25_400, height: pageSize.height / 25_400 }
    })
    await mkdir(pdfDir, { recursive: true })
    await writeFile(join(pdfDir, `${job.code}-${Date.now()}.pdf`), pdf)
    return 'pdf'
  }

  const known = await listPrinters(win.webContents)
  if (!known.some((p) => p.name === printer.name)) {
    throw new PrintError(`Printer "${printer.name}" tidak ditemukan di PC ini.`)
  }
  await new Promise<void>((resolve, reject) => {
    win.webContents.print(
      {
        silent: true,
        printBackground: true,
        deviceName: printer.name!,
        margins: { marginType: 'none' },
        pageSize
      },
      (success, reason) => (success ? resolve() : reject(new PrintError(`Gagal mencetak: ${reason}`)))
    )
  })
  return 'printed'
}

export function closePrintWindow(): void {
  if (printWin && !printWin.isDestroyed()) printWin.destroy()
  printWin = null
  ready = null
}

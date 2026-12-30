import { app, BrowserWindow, shell, type BrowserWindowConstructorOptions } from 'electron'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import type { AppConfig } from '@shared/types'
import icon from '../../resources/icon.png?asset'

export type Route = 'setup' | 'display' | 'caller' | 'admin'

export function routeFor(config: AppConfig): Route {
  switch (config.role) {
    case 'DISPLAY':
      return 'display'
    case 'CALLER':
      return config.counterId ? 'caller' : 'setup'
    case 'ADMIN':
      return 'admin'
    default:
      return 'setup'
  }
}

const WINDOW_OPTIONS: Record<Route, BrowserWindowConstructorOptions> = {
  // Kiosk hanya di build terpasang; saat development tetap bisa keluar/inspect.
  display: { fullscreen: true, kiosk: app.isPackaged, frame: !app.isPackaged },
  caller: { width: 1280, height: 800, minWidth: 1024, minHeight: 680 },
  admin: { width: 1200, height: 800, minWidth: 900, minHeight: 600 },
  setup: { width: 820, height: 880, minWidth: 640, minHeight: 600 }
}

export function loadRoute(win: BrowserWindow, route: Route | 'print'): void {
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#/${route}`)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'), { hash: `/${route}` })
  }
}

export function createRoleWindow(route: Route, onOpenSetup: () => void): BrowserWindow {
  const win = new BrowserWindow({
    ...WINDOW_OPTIONS[route],
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    title: 'G-AntreEasy',
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Layar depan harus bisa bersuara tanpa disentuh dulu (kebijakan autoplay Chromium).
      autoplayPolicy: 'no-user-gesture-required'
    }
  })

  win.once('ready-to-show', () => win.show())

  // Link eksternal dibuka di browser, bukan di jendela aplikasi.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  // Shortcut tersembunyi untuk kembali ke Setup (nanti diproteksi PIN admin di Fase 4).
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key === 'F12') {
      event.preventDefault()
      onOpenSetup()
    }
    if (is.dev && input.type === 'keyDown' && input.key === 'F12' && !input.control) {
      win.webContents.toggleDevTools()
    }
  })

  loadRoute(win, route)
  return win
}

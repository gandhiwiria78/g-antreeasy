// Media promo lokal untuk layar display. File dibaca dari folder media lewat protokol
// antrian-media:// sehingga renderer tidak perlu akses file:// (diblokir CSP & sandbox).
import { app, dialog, net, protocol, shell, type BrowserWindow, type OpenDialogOptions } from 'electron'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AudioFileStatus, MediaItem } from '@shared/api'
import { SPEECH_WORDS } from '@shared/speech'
import { audioDir, dataDir, mediaDir } from './paths'

export const MEDIA_SCHEME = 'antrian-media'

const KINDS: Record<string, MediaItem['kind']> = {
  '.jpg': 'image',
  '.jpeg': 'image',
  '.png': 'image',
  '.webp': 'image',
  '.gif': 'image',
  '.mp4': 'video',
  '.webm': 'video'
}

/** Wajib dipanggil sebelum app ready. */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MEDIA_SCHEME,
      privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true }
    }
  ])
}

export function handleMediaProtocol(): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    const url = new URL(request.url)
    // basename(): hanya file langsung di folder yang ditentukan, tidak bisa keluar lewat ../
    const name = basename(decodeURIComponent(url.pathname))
    // antrian-media://audio/<kata> → file suara; ://background/… → gambar latar; ://local/<file> → media promo
    const file =
      url.host === 'audio' ? resolveAudio(name)?.file : url.host === 'background' ? backgroundFile() : mediaFile(name)
    if (!file) return new Response('Not found', { status: 404, headers: CORS })
    const res = await net.fetch(pathToFileURL(file).toString(), { headers: request.headers })
    // Suara diambil dengan fetch() dari halaman aplikasi (origin lain) → butuh header CORS.
    const headers = new Headers(res.headers)
    for (const [k, v] of Object.entries(CORS)) headers.set(k, v)
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
  })
}

// Isi skema ini hanya file media/suara lokal yang memang ditampilkan ke publik.
const CORS = { 'Access-Control-Allow-Origin': '*' }

function mediaFile(name: string): string | null {
  const file = join(mediaDir(), name)
  return KINDS[extname(name).toLowerCase()] && existsSync(file) ? file : null
}

/** Daftar media urut nama file (beri awalan 01_, 02_ untuk mengatur urutan). */
export async function listMedia(): Promise<MediaItem[]> {
  const dir = mediaDir()
  await mkdir(dir, { recursive: true })
  const files = await readdir(dir)
  return files
    .filter((f) => KINDS[extname(f).toLowerCase()])
    .sort((a, b) => a.localeCompare(b, 'id', { numeric: true }))
    .map((f) => ({ name: f, kind: KINDS[extname(f).toLowerCase()], url: `${MEDIA_SCHEME}://local/${encodeURIComponent(f)}` }))
}

export async function openMediaFolder(): Promise<string> {
  const dir = mediaDir()
  await mkdir(dir, { recursive: true })
  await shell.openPath(dir)
  return dir
}

// ---------------------------------------------------------------------------
// Suara panggilan: satu file per kata. Rekaman sendiri di C:\ProgramData\AntrianCU\audio
// menimpa file bawaan aplikasi (resources/audio) dengan nama yang sama.
// ---------------------------------------------------------------------------

const AUDIO_EXTS = ['.wav', '.mp3', '.ogg', '.m4a']
const KEY_PATTERN = /^[a-z0-9-]+$/

function bundledAudioDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'audio') : join(app.getAppPath(), 'resources', 'audio')
}

function resolveAudio(key: string): { file: string; source: 'custom' | 'bundled' } | null {
  if (!KEY_PATTERN.test(key)) return null
  for (const [dir, source] of [[audioDir(), 'custom'], [bundledAudioDir(), 'bundled']] as const) {
    for (const ext of AUDIO_EXTS) {
      const file = join(dir, key + ext)
      if (existsSync(file)) return { file, source }
    }
  }
  return null
}

export function audioStatus(): AudioFileStatus[] {
  return SPEECH_WORDS.map(({ key, say, optional }) => ({
    key,
    say,
    optional: optional ?? false,
    source: resolveAudio(key)?.source ?? 'missing'
  }))
}

/** Buka folder rekaman; tulis daftar nama file yang dibutuhkan sebagai panduan. */
export async function openAudioFolder(): Promise<string> {
  const dir = audioDir()
  await mkdir(dir, { recursive: true })
  const list = SPEECH_WORDS.map((w) => `${w.key}.wav`.padEnd(24) + w.say + (w.optional ? '  (opsional)' : '')).join('\r\n')
  await writeFile(
    join(dir, 'DAFTAR-FILE.txt'),
    'Rekaman suara panggilan antrean — satu file per kata.\r\n' +
      'Format: WAV, MP3, OGG, atau M4A. Nama file harus persis seperti di bawah (huruf kecil).\r\n' +
      'Potong hening di awal & akhir, dan rekam semua kata dengan suara & volume yang sama.\r\n' +
      'File di folder ini menggantikan suara bawaan aplikasi.\r\n\r\n' +
      list +
      '\r\n'
  )
  await shell.openPath(dir)
  return dir
}

// ---------------------------------------------------------------------------
// Gambar latar layar depan: satu file C:\ProgramData\AntrianCU\background.<ext>
// ---------------------------------------------------------------------------

const BACKGROUND_EXTS = ['.jpg', '.jpeg', '.png', '.webp']

function backgroundFile(): string | null {
  for (const ext of BACKGROUND_EXTS) {
    const file = join(dataDir(), `background${ext}`)
    if (existsSync(file)) return file
  }
  return null
}

/** URL gambar latar (dengan versi agar gambar baru tidak tertahan cache), null bila tidak ada. */
export async function backgroundUrl(): Promise<string | null> {
  const file = backgroundFile()
  if (!file) return null
  const { mtimeMs } = await stat(file)
  return `${MEDIA_SCHEME}://background/${basename(file)}?v=${Math.round(mtimeMs)}`
}

async function removeBackground(): Promise<void> {
  for (const ext of BACKGROUND_EXTS) await rm(join(dataDir(), `background${ext}`), { force: true })
}

/** Pilih gambar lewat dialog lalu salin ke folder data. null bila dibatalkan. */
export async function chooseBackground(parent: BrowserWindow | null): Promise<string | null> {
  const options: OpenDialogOptions = {
    title: 'Pilih gambar latar layar depan',
    properties: ['openFile'],
    filters: [{ name: 'Gambar', extensions: BACKGROUND_EXTS.map((e) => e.slice(1)) }]
  }
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
  const source = result.filePaths[0]
  if (result.canceled || !source) return null
  const ext = extname(source).toLowerCase()
  if (!BACKGROUND_EXTS.includes(ext)) throw new Error('Format gambar harus JPG, PNG, atau WebP.')
  await mkdir(dataDir(), { recursive: true })
  await removeBackground()
  await copyFile(source, join(dataDir(), `background${ext}`))
  return backgroundUrl()
}

export async function clearBackground(): Promise<void> {
  await removeBackground()
}

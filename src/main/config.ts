import { app, safeStorage } from 'electron'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AppConfig, PublicAppConfig, SaveConfigInput } from '@shared/types'

// Di disk password disimpan terenkripsi (DPAPI Windows via safeStorage).
interface StoredConfig extends Omit<AppConfig, 'db'> {
  db: Omit<AppConfig['db'], 'password'> & { passwordEnc: string }
}

const DEFAULT_CONFIG: AppConfig = {
  role: null,
  db: { host: '192.168.1.10', port: 5432, database: 'antrian_cu', user: 'antrian', password: '' },
  server: { enabled: false },
  counterId: null,
  printer: { name: null, paperWidth: 58 },
  autoStart: true,
  adminPinHash: null
}

const PIN_PATTERN = /^\d{4,8}$/

function hashPin(pin: string): string {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('hex')}$${scryptSync(pin, salt, 32).toString('hex')}`
}

/** true bila PIN cocok, atau bila PC ini memang tidak memakai PIN. */
export function verifyAdminPin(pin: string): boolean {
  const stored = loadConfig().adminPinHash
  if (!stored) return true
  const [, saltHex, hashHex] = stored.split('$')
  const expected = Buffer.from(hashHex, 'hex')
  const actual = scryptSync(pin, Buffer.from(saltHex, 'hex'), expected.length)
  return timingSafeEqual(expected, actual)
}

let cache: AppConfig | null = null

function configPath(): string {
  return join(app.getPath('userData'), 'config.json')
}

function encrypt(plain: string): string {
  if (!plain) return ''
  if (!safeStorage.isEncryptionAvailable()) return 'plain:' + plain
  return safeStorage.encryptString(plain).toString('base64')
}

function decrypt(stored: string): string {
  if (!stored) return ''
  if (stored.startsWith('plain:')) return stored.slice('plain:'.length)
  return safeStorage.decryptString(Buffer.from(stored, 'base64'))
}

export function loadConfig(): AppConfig {
  if (cache) return cache
  const file = configPath()
  if (!existsSync(file)) {
    cache = structuredClone(DEFAULT_CONFIG)
    return cache
  }
  try {
    const stored = JSON.parse(readFileSync(file, 'utf8')) as StoredConfig
    const { passwordEnc, ...db } = stored.db
    cache = {
      ...DEFAULT_CONFIG,
      ...stored,
      db: { ...DEFAULT_CONFIG.db, ...db, password: decrypt(passwordEnc) },
      printer: { ...DEFAULT_CONFIG.printer, ...stored.printer }
    }
  } catch (err) {
    console.error('[config] gagal membaca config.json, pakai default:', err)
    cache = structuredClone(DEFAULT_CONFIG)
  }
  return cache
}

export function saveConfig(input: SaveConfigInput): AppConfig {
  const current = loadConfig()
  const { adminPin, clearAdminPin, ...rest } = input
  if (adminPin && !PIN_PATTERN.test(adminPin)) throw new Error('PIN admin harus 4–8 angka.')
  const next: AppConfig = {
    ...rest,
    adminPinHash: clearAdminPin ? null : adminPin ? hashPin(adminPin) : current.adminPinHash,
    db: {
      ...input.db,
      // PC server selalu konek ke server bawaannya sendiri.
      host: input.server.enabled ? '127.0.0.1' : input.db.host,
      password: input.db.password || current.db.password
    }
  }
  const { password, ...db } = next.db
  const stored: StoredConfig = { ...next, db: { ...db, passwordEnc: encrypt(password) } }
  writeFileSync(configPath(), JSON.stringify(stored, null, 2), 'utf8')
  cache = next
  return next
}

export function toPublicConfig(config: AppConfig): PublicAppConfig {
  const { adminPinHash, ...rest } = config
  const { password, ...db } = config.db
  return { ...rest, db: { ...db, hasPassword: password.length > 0 }, hasAdminPin: adminPinHash !== null }
}

export function isConfigured(config: AppConfig): boolean {
  return config.role !== null && config.db.host.length > 0
}

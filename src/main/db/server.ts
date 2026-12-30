// Server PostgreSQL yang ikut di paket aplikasi (mode "PC ini sebagai server database").
// Dikelola lewat pg_ctl, bukan postgres.exe langsung: pg_ctl menurunkan hak akses bila
// aplikasi berjalan sebagai Administrator, menunggu server siap, dan mematikan dengan bersih.
import { app, safeStorage } from 'electron'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import pg from 'pg'
import type { DbConfig } from '@shared/types'
import { dataDir } from '../paths'

const SUPERUSER = 'postgres'
// Windows: STATUS_DLL_NOT_FOUND (0xC0000135) sebagai exit code unsigned.
const EXIT_DLL_NOT_FOUND = 3221225781

const serverDir = dataDir

const paths = {
  data: () => join(serverDir(), 'pgdata'),
  log: () => join(serverDir(), 'postgres.log'),
  secret: () => join(serverDir(), 'superuser.key')
}

function binDir(): string {
  // Build terpasang: binary disalin ke resources/pgsql (lihat electron-builder.yml).
  return app.isPackaged
    ? join(process.resourcesPath, 'pgsql', 'bin')
    : join(app.getAppPath(), 'node_modules', '@embedded-postgres', 'windows-x64', 'native', 'bin')
}

interface RunResult {
  code: number | null
  output: string
}

// Selesai pada event 'exit', bukan 'close': postgres yang dijalankan pg_ctl bisa mewarisi
// handle pipe dan menahannya terbuka selama server hidup.
function run(exe: string, args: string[]): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(join(binDir(), exe), args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, LC_MESSAGES: 'C' }
    })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('error', reject)
    child.on('exit', (code) => {
      child.stdout.destroy()
      child.stderr.destroy()
      resolve({ code, output: output.trim() })
    })
  })
}

function fail(step: string, result: RunResult): never {
  if (result.code === EXIT_DLL_NOT_FOUND) {
    throw new Error(
      'PostgreSQL tidak bisa jalan: Microsoft Visual C++ Redistributable (x64) belum terpasang di PC ini.'
    )
  }
  throw new Error(`${step} gagal (kode ${result.code}): ${result.output || 'lihat ' + paths.log()}`)
}

/** Password superuser dibuat acak sekali, disimpan terenkripsi DPAPI di samping folder data. */
async function superPassword(): Promise<string> {
  const file = paths.secret()
  if (existsSync(file)) {
    const raw = await readFile(file)
    try {
      return safeStorage.decryptString(raw)
    } catch {
      throw new Error(
        'Kunci server database dibuat oleh user Windows lain. Jalankan aplikasi dengan user yang sama.'
      )
    }
  }
  const pw = randomBytes(24).toString('base64url')
  await mkdir(serverDir(), { recursive: true })
  await writeFile(file, safeStorage.encryptString(pw))
  return pw
}

// Superuser hanya boleh dari PC ini sendiri; user aplikasi boleh dari subnet LAN yang sama.
const PG_HBA = `# Dibuat oleh G-AntreEasy — jangan diubah manual.
# TYPE  DATABASE  USER      ADDRESS        METHOD
host    all       ${SUPERUSER}  127.0.0.1/32   scram-sha-256
host    all       ${SUPERUSER}  ::1/128        scram-sha-256
host    all       ${SUPERUSER}  samenet        reject
host    all       all       127.0.0.1/32   scram-sha-256
host    all       all       ::1/128        scram-sha-256
host    all       all       samenet        scram-sha-256
`

async function initCluster(password: string): Promise<void> {
  const data = paths.data()
  await mkdir(serverDir(), { recursive: true })
  const pwFile = join(serverDir(), `pw-${randomBytes(6).toString('hex')}.tmp`)
  await writeFile(pwFile, password + '\n')
  try {
    const result = await run('initdb.exe', [
      `--pgdata=${data}`,
      `--username=${SUPERUSER}`,
      `--pwfile=${pwFile}`,
      '--auth=scram-sha-256',
      '--encoding=UTF8',
      '--no-locale'
    ])
    if (result.code !== 0) {
      await rm(data, { recursive: true, force: true })
      fail('Inisialisasi database (initdb)', result)
    }
  } finally {
    await rm(pwFile, { force: true })
  }
  await writeFile(join(data, 'pg_hba.conf'), PG_HBA)
  const conf = await readFile(join(data, 'postgresql.conf'), 'utf8')
  await writeFile(
    join(data, 'postgresql.conf'),
    conf + "\n# G-AntreEasy\nlisten_addresses = '*'\nlog_timezone = 'Asia/Jakarta'\n"
  )
}

async function isRunning(): Promise<boolean> {
  const result = await run('pg_ctl.exe', ['status', '-D', paths.data()])
  return result.code === 0
}

let startedPort: number | null = null

/**
 * Pastikan server lokal berjalan di port yang diminta, lalu pastikan role & database
 * aplikasi ada dengan password dari Setup. Aman dipanggil berulang.
 */
export async function ensureServer(db: DbConfig): Promise<void> {
  if (!db.password) throw new Error('Isi password untuk user database aplikasi.')
  const superPw = await superPassword()
  if (!existsSync(join(paths.data(), 'PG_VERSION'))) await initCluster(superPw)

  if (startedPort !== db.port || !(await isRunning())) {
    // Server sisa dari sesi sebelumnya (mis. aplikasi crash) dihentikan dulu agar
    // berjalan ulang dengan port & konfigurasi terkini.
    if (await isRunning()) await stopServer(true)
    const result = await run('pg_ctl.exe', [
      'start',
      '-D', paths.data(),
      '-l', paths.log(),
      '-w', '-t', '30',
      '-o', `-p ${db.port}`
    ])
    if (result.code !== 0) fail('Menyalakan server database', result)
    startedPort = db.port
  }

  await ensureAppRole(superPw, db)
}

async function ensureAppRole(superPw: string, db: DbConfig): Promise<void> {
  const client = new pg.Client({
    host: '127.0.0.1',
    port: db.port,
    user: SUPERUSER,
    password: superPw,
    database: 'postgres'
  })
  await client.connect()
  try {
    const role = client.escapeIdentifier(db.user)
    const pw = client.escapeLiteral(db.password)
    const { rowCount: hasRole } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [db.user])
    await client.query(
      hasRole ? `ALTER ROLE ${role} WITH LOGIN PASSWORD ${pw}` : `CREATE ROLE ${role} LOGIN PASSWORD ${pw}`
    )
    const { rowCount: hasDb } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [db.database])
    if (!hasDb) {
      await client.query(`CREATE DATABASE ${client.escapeIdentifier(db.database)} OWNER ${role}`)
    }
  } finally {
    await client.end()
  }
}

/** Matikan server lokal (fast shutdown: koneksi diputus, data tetap konsisten). */
export async function stopServer(force = false): Promise<void> {
  if (startedPort === null && !force) return
  startedPort = null
  if (!existsSync(join(paths.data(), 'PG_VERSION'))) return
  await run('pg_ctl.exe', ['stop', '-D', paths.data(), '-m', 'fast', '-w', '-t', '30'])
}

export function isServerStarted(): boolean {
  return startedPort !== null
}

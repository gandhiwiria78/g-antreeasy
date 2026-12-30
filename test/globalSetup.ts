// Menyalakan PostgreSQL asli (binary yang sama dengan server bawaan aplikasi) di folder
// sementara untuk seluruh tes, lalu mematikannya setelah selesai.
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { TestProject } from 'vitest/node'

declare module 'vitest' {
  export interface ProvidedContext {
    pgPort: number
  }
}

const BIN = resolve('node_modules/@embedded-postgres/windows-x64/native/bin')

function run(exe: string, args: string[]): Promise<string> {
  return new Promise((ok, fail) => {
    const child = spawn(join(BIN, exe), args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('error', fail)
    child.on('exit', (code) => {
      child.stdout.destroy()
      child.stderr.destroy()
      if (code === 0) ok(out)
      else fail(new Error(`${exe} gagal (${code}): ${out}`))
    })
  })
}

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const srv = createServer()
    srv.on('error', fail)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as { port: number }
      srv.close(() => ok(port))
    })
  })
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const dir = await mkdtemp(join(tmpdir(), 'antrian-test-pg-'))
  const data = join(dir, 'data')
  const port = await freePort()

  await run('initdb.exe', [`--pgdata=${data}`, '--username=postgres', '--auth=trust', '--encoding=UTF8', '--no-locale'])
  await run('pg_ctl.exe', [
    'start', '-D', data, '-l', join(dir, 'postgres.log'), '-w', '-t', '30',
    '-o', `-p ${port} -c listen_addresses=127.0.0.1 -c fsync=off -c max_connections=200`
  ])
  project.provide('pgPort', port)

  return async () => {
    await run('pg_ctl.exe', ['stop', '-D', data, '-m', 'immediate', '-w']).catch(() => undefined)
    await rm(dir, { recursive: true, force: true })
  }
}

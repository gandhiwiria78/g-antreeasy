import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { inject } from 'vitest'
import { runMigrations } from '../src/main/db/migrate'
import { buildPool } from '../src/main/db/pool'

export interface TestDb {
  pool: pg.Pool
  port: number
  database: string
  ids: { setor: number; kredit: number; cs: number; kasir1: number; kasir2: number; kredit1: number; cs1: number }
  /** Client terpisah (bukan dari pool) untuk LISTEN. */
  client(): Promise<pg.Client>
  close(): Promise<void>
}

/** Database baru yang sudah dimigrasi + loket kedua untuk layanan Setor (Kasir 2). */
export async function createTestDb(): Promise<TestDb> {
  const port = inject('pgPort')
  const database = 't_' + randomBytes(5).toString('hex')
  const conn = { host: '127.0.0.1', port, user: 'postgres', password: '' }

  const admin = new pg.Client({ ...conn, database: 'postgres' })
  await admin.connect()
  await admin.query(`CREATE DATABASE ${database}`)
  await admin.end()

  const pool = buildPool({ ...conn, database }, 'antrian-test', 30)
  await runMigrations(pool)
  await pool.query(
    `INSERT INTO counters (service_id, number, name) SELECT id, 2, 'Kasir 2' FROM services WHERE code = 'SETOR'`
  )
  const { rows } = await pool.query<{ code: string; id: number }>(
    `SELECT s.code, s.id FROM services s
     UNION ALL SELECT c.name, c.id FROM counters c`
  )
  const id = (code: string): number => rows.find((r) => r.code === code)!.id

  const clients: pg.Client[] = []
  return {
    pool,
    port,
    database,
    ids: {
      setor: id('SETOR'),
      kredit: id('KREDIT'),
      cs: id('CS'),
      kasir1: id('Kasir 1'),
      kasir2: id('Kasir 2'),
      kredit1: id('Kredit 1'),
      cs1: id('CS 1')
    },
    async client() {
      const c = new pg.Client({ ...conn, database })
      await c.connect()
      clients.push(c)
      return c
    },
    async close() {
      await Promise.all(clients.map((c) => c.end()))
      await pool.end()
    }
  }
}

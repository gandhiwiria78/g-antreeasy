import type pg from 'pg'

// File migrasi di-bundle saat build; urutan ditentukan dari nama file (001_, 002_, ...).
const files = import.meta.glob<string>('./migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true
})

const MIGRATIONS = Object.entries(files)
  .map(([path, sql]) => ({ name: path.split('/').pop()!.replace(/\.sql$/, ''), sql }))
  .sort((a, b) => a.name.localeCompare(b.name))

// Kunci advisory supaya beberapa PC yang start bersamaan tidak menjalankan migrasi ganda.
const LOCK_KEY = 74_201_001

/** Jalankan migrasi yang belum diterapkan. Mengembalikan semua nama migrasi yang sudah terpasang. */
export async function runMigrations(pool: pg.Pool): Promise<string[]> {
  const client = await pool.connect()
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY])
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name       text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`
    )
    const { rows } = await client.query<{ name: string }>('SELECT name FROM schema_migrations')
    const applied = new Set(rows.map((r) => r.name))

    for (const m of MIGRATIONS) {
      if (applied.has(m.name)) continue
      try {
        await client.query('BEGIN')
        await client.query(m.sql)
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [m.name])
        await client.query('COMMIT')
        applied.add(m.name)
        console.log(`[migrate] applied ${m.name}`)
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined)
        throw new Error(`Migrasi ${m.name} gagal: ${(err as Error).message}`)
      }
    }
    return [...applied].sort()
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => undefined)
    client.release()
  }
}

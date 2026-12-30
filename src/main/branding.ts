// Baca & simpan identitas CU di tabel settings (berlaku untuk semua PC).
import type pg from 'pg'
import { SETTINGS_CHANNEL, validateBranding, type BrandingInput } from '@shared/branding'
import type { Branding } from '@shared/queue'

export class BrandingError extends Error {}

interface StoredLogo {
  data: string
  updatedAt: string
}

export async function getBranding(pool: pg.Pool): Promise<Branding> {
  const { rows } = await pool.query<{ key: string; value: unknown }>(
    `SELECT key, CASE WHEN key = 'org_logo' THEN value - 'data' ELSE value END AS value
       FROM settings WHERE key IN ('org_name', 'org_subtitle', 'running_text', 'org_logo')`
  )
  const get = (key: string): string => {
    const v = rows.find((r) => r.key === key)?.value
    return typeof v === 'string' ? v : ''
  }
  const logo = rows.find((r) => r.key === 'org_logo')?.value as Partial<StoredLogo> | undefined
  return {
    orgName: get('org_name'),
    orgSubtitle: get('org_subtitle'),
    runningText: get('running_text'),
    logoVersion: logo?.updatedAt ?? null
  }
}

/** Data URL logo, null bila belum diatur. */
export async function getLogo(pool: pg.Pool): Promise<string | null> {
  const { rows } = await pool.query<{ data: string | null }>(
    `SELECT value ->> 'data' AS data FROM settings WHERE key = 'org_logo'`
  )
  return rows[0]?.data ?? null
}

/** Simpan identitas CU lalu kabari semua PC lewat NOTIFY. */
export async function saveBranding(pool: pg.Pool, input: BrandingInput): Promise<Branding> {
  const error = validateBranding(input)
  if (error) throw new BrandingError(error)

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const upsert = `INSERT INTO settings (key, value) VALUES ($1, $2)
                    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`
    await client.query(upsert, ['org_name', JSON.stringify(input.orgName.trim())])
    await client.query(upsert, ['org_subtitle', JSON.stringify(input.orgSubtitle.trim())])
    await client.query(upsert, ['running_text', JSON.stringify(input.runningText.trim())])
    if (input.logo === null) {
      await client.query(`DELETE FROM settings WHERE key = 'org_logo'`)
    } else if (typeof input.logo === 'string') {
      const logo: StoredLogo = { data: input.logo, updatedAt: new Date().toISOString() }
      await client.query(upsert, ['org_logo', JSON.stringify(logo)])
    }
    await client.query('SELECT pg_notify($1, $2)', [SETTINGS_CHANNEL, JSON.stringify({ type: 'branding.changed' })])
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw err
  } finally {
    client.release()
  }
  return getBranding(pool)
}

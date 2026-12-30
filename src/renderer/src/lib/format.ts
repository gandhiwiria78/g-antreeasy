// Waktu selalu ditampilkan dalam zona waktu kantor (sama dengan DB_TIMEZONE di main).
export const OFFICE_TZ = 'Asia/Jakarta'
export const OFFICE_TZ_LABEL = 'WIB'

const timeFmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: OFFICE_TZ,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
})
const shortTimeFmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: OFFICE_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
})
const dateFmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: OFFICE_TZ,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric'
})

/** 09:41:22 (id-ID memakai titik; diganti titik dua agar seperti jam digital). */
export function formatTime(value: Date | string): string {
  return timeFmt.format(new Date(value)).replace(/\./g, ':')
}

export function formatShortTime(value: Date | string): string {
  return shortTimeFmt.format(new Date(value)).replace(/\./g, ':')
}

/** Senin, 2 November 2026 */
export function formatDate(value: Date | string): string {
  return dateFmt.format(new Date(value))
}

const shortDateFmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: OFFICE_TZ,
  day: 'numeric',
  month: 'short',
  year: 'numeric'
})

/** 2 Nov 2026 — untuk struk 58 mm yang sempit. */
export function formatShortDate(value: Date | string): string {
  return shortDateFmt.format(new Date(value))
}

/** Durasi sejak `from` dalam mm:ss atau h:mm:ss. */
export function formatElapsed(from: string, now: Date): string {
  const total = Math.max(0, Math.floor((now.getTime() - new Date(from).getTime()) / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = String(m).padStart(h ? 2 : 1, '0')
  const ss = String(s).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

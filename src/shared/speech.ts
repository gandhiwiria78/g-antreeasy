// Susunan kata panggilan antrean. Setiap kata = satu file suara (rekaman per kata),
// mis. "A123 ke Kasir 1" → bel, nomor-antrean, a, seratus, 23 (atau dua·puluh·tiga), silakan-menuju, kasir, satu.
import type { QueueEvent } from './queue'

const DIGITS = ['nol', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan']

/**
 * Satu langkah di playlist: nama file kata, atau rekaman bilangan utuh (mis. "23" =
 * "dua puluh tiga") yang dipakai bila filenya ada — kalau tidak, dirangkai dari `fallback`.
 */
export type PlayItem = string | { key: string; fallback: string[] }

/** 1–99 → kata. */
function belowHundred(n: number): string[] {
  if (n === 0) return []
  if (n < 10) return [DIGITS[n]]
  if (n === 10) return ['sepuluh']
  if (n === 11) return ['sebelas']
  if (n < 20) return [DIGITS[n - 10], 'belas']
  const tens = Math.floor(n / 10)
  const ones = n % 10
  return ones ? [DIGITS[tens], 'puluh', DIGITS[ones]] : [DIGITS[tens], 'puluh']
}

/** Angka 0–9999 → urutan langkah suara. 12–99 memakai rekaman bilangan utuh bila tersedia. */
export function numberToItems(n: number): PlayItem[] {
  if (!Number.isInteger(n) || n < 0 || n > 9999) throw new RangeError(`Angka di luar jangkauan: ${n}`)
  if (n === 0) return ['nol']
  const items: PlayItem[] = []

  const thousands = Math.floor(n / 1000)
  if (thousands === 1) items.push('seribu')
  else if (thousands > 1) items.push(DIGITS[thousands], 'ribu')

  const hundreds = Math.floor((n % 1000) / 100)
  if (hundreds === 1) items.push('seratus')
  else if (hundreds > 1) items.push(DIGITS[hundreds], 'ratus')

  const rest = n % 100
  if (rest >= 12) items.push({ key: String(rest), fallback: belowHundred(rest) })
  else items.push(...belowHundred(rest))
  return items
}

/** Angka 0–9999 → kata bahasa Indonesia (tanpa rekaman bilangan utuh). */
export function numberToWords(n: number): string[] {
  return numberToItems(n).flatMap((i) => (typeof i === 'string' ? [i] : i.fallback))
}

export interface SpeechWord {
  key: string
  say: string
  /** Opsional: rekaman bilangan utuh 12–99; bila tidak ada, dirangkai dari kata. */
  optional?: boolean
}

/** Semua file kata (untuk daftar rekaman & pengecekan file). */
export const SPEECH_WORDS: SpeechWord[] = [
  { key: 'bel', say: '(bunyi bel pembuka)' },
  { key: 'nomor-antrean', say: 'nomor antrean' },
  { key: 'silakan-menuju', say: 'silakan menuju' },
  { key: 'kasir', say: 'tujuan layanan Setor ("kasir")' },
  { key: 'customer-service', say: 'tujuan layanan Kredit ("divisi kredit")' },
  { key: 'cs', say: 'tujuan layanan CS: pengaduan / rekening koran ("customer service")' },
  // Kata tujuan lain yang bisa dipilih untuk layanan baru di halaman Admin.
  ...['teller', 'meja', 'loket', 'counter'].map((w) => ({ key: w, say: `tujuan "${w}"`, optional: true })),
  ...DIGITS.map((d) => ({ key: d, say: d })),
  ...['sepuluh', 'sebelas', 'belas', 'puluh', 'seratus', 'ratus', 'seribu', 'ribu'].map((w) => ({ key: w, say: w })),
  ...'abcdefghijklmnopqrstuvwxyz'.split('').map((c) => ({ key: c, say: `huruf ${c.toUpperCase()}` })),
  ...Array.from({ length: 88 }, (_, i) => i + 12).map((n) => ({
    key: String(n),
    say: belowHundred(n).join(' '),
    optional: true
  }))
]

/**
 * Urutan suara untuk panggilan (event ticket.called / ticket.recalled).
 * Nomor tiket dibaca sebagai angka utuh: A023 → "A dua puluh tiga".
 */
export function callPlaylist(event: Pick<QueueEvent, 'ticket' | 'service' | 'counter'>): PlayItem[] {
  const playlist: PlayItem[] = ['bel', 'nomor-antrean', event.service.prefix.toLowerCase(), ...numberToItems(event.ticket.number)]
  if (event.counter) {
    playlist.push('silakan-menuju', event.service.audioKey, ...numberToItems(event.counter.number))
  }
  return playlist
}

/** Semua file yang mungkin dipakai sebuah playlist (untuk preload). */
export function playlistKeys(items: PlayItem[]): string[] {
  return items.flatMap((i) => (typeof i === 'string' ? [i] : [i.key, ...i.fallback]))
}

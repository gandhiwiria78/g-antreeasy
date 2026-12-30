import { describe, expect, it } from 'vitest'
import { callPlaylist, numberToItems, numberToWords, playlistKeys, SPEECH_WORDS } from '@shared/speech'

const say = (n: number): string => numberToWords(n).join(' ')

describe('numberToWords', () => {
  it.each([
    [1, 'satu'],
    [9, 'sembilan'],
    [10, 'sepuluh'],
    [11, 'sebelas'],
    [12, 'dua belas'],
    [19, 'sembilan belas'],
    [20, 'dua puluh'],
    [23, 'dua puluh tiga'],
    [99, 'sembilan puluh sembilan'],
    [100, 'seratus'],
    [101, 'seratus satu'],
    [110, 'seratus sepuluh'],
    [111, 'seratus sebelas'],
    [115, 'seratus lima belas'],
    [123, 'seratus dua puluh tiga'],
    [200, 'dua ratus'],
    [999, 'sembilan ratus sembilan puluh sembilan'],
    [1000, 'seribu'],
    [1001, 'seribu satu'],
    [1250, 'seribu dua ratus lima puluh'],
    [2015, 'dua ribu lima belas'],
    [0, 'nol']
  ])('%i → %s', (n, words) => {
    expect(say(n)).toBe(words)
  })

  it('menolak angka di luar 0–9999', () => {
    expect(() => numberToWords(10000)).toThrow(RangeError)
    expect(() => numberToWords(-1)).toThrow(RangeError)
    expect(() => numberToWords(1.5)).toThrow(RangeError)
  })

  it('setiap kata & rekaman bilangan 0–9999 ada di daftar rekaman', () => {
    const keys = new Set(SPEECH_WORDS.map((w) => w.key))
    for (let n = 0; n <= 9999; n++) for (const k of playlistKeys(numberToItems(n))) expect(keys.has(k)).toBe(true)
  })
})

describe('callPlaylist', () => {
  const event = {
    ticket: { number: 123 },
    service: { prefix: 'A', audioKey: 'kasir' },
    counter: { number: 1 }
  } as Parameters<typeof callPlaylist>[0]

  it('A123 ke Kasir 1 — sisa 23 memakai rekaman bilangan utuh bila ada', () => {
    expect(callPlaylist(event)).toEqual([
      'bel', 'nomor-antrean', 'a', 'seratus',
      { key: '23', fallback: ['dua', 'puluh', 'tiga'] },
      'silakan-menuju', 'kasir', 'satu'
    ])
  })

  it('1–11 selalu kata tunggal; 12–99 rekaman utuh dengan cadangan kata', () => {
    expect(numberToItems(11)).toEqual(['sebelas'])
    expect(numberToItems(12)).toEqual([{ key: '12', fallback: ['dua', 'belas'] }])
    expect(numberToItems(205)).toEqual(['dua', 'ratus', 'lima'])
    expect(numberToItems(1064)).toEqual(['seribu', { key: '64', fallback: ['enam', 'puluh', 'empat'] }])
    expect(playlistKeys(numberToItems(99))).toEqual(['99', 'sembilan', 'puluh', 'sembilan'])
  })

  it('B007 ke CS 2', () => {
    const e = { ticket: { number: 7 }, service: { prefix: 'B', audioKey: 'customer-service' }, counter: { number: 2 } }
    expect(callPlaylist(e as typeof event)).toEqual([
      'bel', 'nomor-antrean', 'b', 'tujuh', 'silakan-menuju', 'customer-service', 'dua'
    ])
  })
})

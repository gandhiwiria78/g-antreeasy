// Akun petugas (operator) pemanggil. Dikelola dari halaman Admin; dipakai login di PC Kasir / Kredit / CS.

export const USER_RULES = {
  usernameMin: 3,
  usernameMax: 20,
  fullNameMin: 2,
  fullNameMax: 40,
  passwordMin: 4,
  passwordMax: 32,
  /** Salah kata sandi berturut-turut sebelum akun dikunci sementara di PC ini. */
  maxFailures: 5,
  lockSeconds: 60
} as const

export interface UserAdmin {
  id: number
  username: string
  fullName: string
  active: boolean
  /** Jumlah panggilan yang pernah dilakukan (akun yang sudah dipakai sebaiknya dinonaktifkan, bukan dihapus). */
  callCount: number
}

export interface UserInput {
  /** Kosong = akun baru. */
  id?: number
  username: string
  fullName: string
  /** Wajib untuk akun baru; kosong pada akun lama = kata sandi tidak diubah. */
  password: string
  active: boolean
}

/** Petugas yang sedang masuk di PC ini. */
export interface Operator {
  id: number
  username: string
  fullName: string
}

export interface OperatorStatus {
  /** Ada petugas aktif, jadi pemanggil wajib masuk dulu. */
  required: boolean
  operator: Operator | null
}

export const normalizeUsername = (u: string): string => u.trim().toLowerCase()

/** null bila valid, selain itu pesan kesalahan untuk ditampilkan. */
export function validateUser(input: UserInput): string | null {
  const r = USER_RULES
  const username = normalizeUsername(input.username)
  if (username.length < r.usernameMin || username.length > r.usernameMax || !/^[a-z0-9._]+$/.test(username)) {
    return `Nama pengguna ${r.usernameMin}–${r.usernameMax} karakter: huruf kecil, angka, titik, atau garis bawah.`
  }
  const name = input.fullName.trim()
  if (name.length < r.fullNameMin) return 'Nama petugas wajib diisi.'
  if (name.length > r.fullNameMax) return `Nama petugas maksimal ${r.fullNameMax} karakter.`
  if (input.id === undefined && input.password === '') return 'Kata sandi wajib diisi untuk akun baru.'
  if (input.password !== '' && (input.password.length < r.passwordMin || input.password.length > r.passwordMax)) {
    return `Kata sandi ${r.passwordMin}–${r.passwordMax} karakter.`
  }
  return null
}

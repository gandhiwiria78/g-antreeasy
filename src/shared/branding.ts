// Identitas CU (nama, subjudul, teks berjalan, logo) — disimpan di tabel settings sehingga
// berlaku untuk semua PC. Ketentuan di sini dipakai Setup (validasi saat memilih) dan main
// process (validasi sebelum menyimpan).

export const BRANDING_RULES = {
  orgNameMax: 32,
  orgSubtitleMax: 60,
  runningTextMax: 240,
  /** Logo sumber: PNG / JPG / WebP, maks 2 MB, minimal 256×256 px, (hampir) persegi. */
  logoTypes: ['image/png', 'image/jpeg', 'image/webp'],
  logoMaxBytes: 2 * 1024 * 1024,
  logoMinPx: 256,
  /** Rasio sisi panjang : sisi pendek maksimal (1,25 = mis. 320×256). */
  logoMaxRatio: 1.25,
  /** Logo disimpan sebagai PNG persegi ukuran ini (cukup tajam untuk TV & struk). */
  logoStoredPx: 256,
  /** Batas data URL yang disimpan (PNG 256 px jauh di bawah ini). */
  logoStoredMaxChars: 400_000
} as const

/** Kanal NOTIFY untuk perubahan pengaturan (selain event antrean). */
export const SETTINGS_CHANNEL = 'app_events'

export interface BrandingInput {
  orgName: string
  orgSubtitle: string
  runningText: string
  /** undefined = logo tidak diubah, null = hapus logo, string = data URL PNG baru. */
  logo?: string | null
}

/** null bila valid, selain itu pesan kesalahan untuk ditampilkan. */
export function validateBranding(input: BrandingInput): string | null {
  const r = BRANDING_RULES
  const name = input.orgName.trim()
  if (name.length < 2) return 'Nama CU wajib diisi.'
  if (name.length > r.orgNameMax) return `Nama CU maksimal ${r.orgNameMax} karakter.`
  if (input.orgSubtitle.trim().length > r.orgSubtitleMax) return `Subjudul maksimal ${r.orgSubtitleMax} karakter.`
  if (input.runningText.trim().length > r.runningTextMax) return `Teks berjalan maksimal ${r.runningTextMax} karakter.`
  if (typeof input.logo === 'string') {
    if (!input.logo.startsWith('data:image/png;base64,')) return 'Logo harus berupa PNG hasil olahan aplikasi.'
    if (input.logo.length > r.logoStoredMaxChars) return 'Ukuran logo terlalu besar.'
  }
  return null
}

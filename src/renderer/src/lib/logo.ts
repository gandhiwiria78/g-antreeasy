import { BRANDING_RULES } from '@shared/branding'

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('File logo tidak bisa dibaca.'))
    reader.readAsDataURL(file)
  })
}

/**
 * Periksa logo sesuai BRANDING_RULES lalu ubah menjadi PNG persegi 256×256 (latar transparan,
 * logo dipusatkan). Gagal → Error berisi pesan yang menjelaskan ketentuan yang dilanggar.
 */
export async function prepareLogo(file: File): Promise<string> {
  const r = BRANDING_RULES
  if (!(r.logoTypes as readonly string[]).includes(file.type)) {
    throw new Error('Format logo harus PNG, JPG, atau WebP.')
  }
  if (file.size > r.logoMaxBytes) {
    throw new Error(`Ukuran file logo maksimal 2 MB (file ini ${(file.size / 1024 / 1024).toFixed(1)} MB).`)
  }

  const img = new Image()
  img.src = await readAsDataUrl(file)
  await img.decode().catch(() => {
    throw new Error('File logo rusak atau bukan gambar.')
  })
  const { naturalWidth: w, naturalHeight: h } = img
  if (Math.min(w, h) < r.logoMinPx) {
    throw new Error(`Logo minimal ${r.logoMinPx}×${r.logoMinPx} piksel (file ini ${w}×${h}).`)
  }
  if (Math.max(w, h) / Math.min(w, h) > r.logoMaxRatio) {
    throw new Error(`Logo harus persegi atau hampir persegi (file ini ${w}×${h}). Potong dulu, mis. menjadi 512×512.`)
  }

  const size = r.logoStoredPx
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  const scale = Math.min(size / w, size / h)
  const dw = w * scale
  const dh = h * scale
  ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh)
  return canvas.toDataURL('image/png')
}

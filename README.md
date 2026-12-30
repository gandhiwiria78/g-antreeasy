# G-AntreEasy

Aplikasi antrean berbasis jaringan LAN untuk kantor pelayanan: **Display & Ambil Tiket** (PC depan), **Pemanggil** (Kasir / Kredit / CS), dan **Admin**.

## Fitur Utama

- **Multi-peran LAN** — satu aplikasi untuk layar display/kiosk, pemanggil di tiap loket, dan panel admin.
- **Database bawaan** — PostgreSQL 18 tertanam di dalam aplikasi, tidak perlu instalasi terpisah.
- **Suara panggilan otomatis** — panggilan nomor dan loket dalam Bahasa Indonesia (rekaman dapat dikustomisasi).
- **Cetak struk & media promo** — mendukung printer thermal (58 mm / 80 mm) serta tampilan gambar/video promo di layar depan.
- **Admin & laporan** — kelola layanan, loket, akun petugas, ekspor laporan CSV, cadangan data, dan pembaruan aplikasi lewat LAN.

## Teknologi

Electron · Vue 3 · Pinia · TypeScript · Tailwind CSS · PostgreSQL · electron-vite · electron-builder

## Panduan Pengguna

Panduan lengkap instalasi, pengaturan awal, dan pengoperasian tersedia di:
- [Panduan-G-AntreEasy.pdf](panduan/Panduan-G-AntreEasy.pdf)
- [Panduan-G-AntreEasy.html](panduan/Panduan-G-AntreEasy.html)

## Development

```bash
npm install
npm run dev        # jalankan mode development
npm run typecheck  # cek tipe TypeScript
npm test           # jalankan tes integrasi
npm run build:win  # buat installer Windows di folder dist/
```

Tekan `Ctrl+Shift+F12` kapan saja di dalam aplikasi untuk membuka halaman **Setup**.

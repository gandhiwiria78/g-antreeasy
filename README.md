# G-AntreEasy

Aplikasi antrian berbasis LAN: Display & Ambil Tiket (PC depan), Pemanggil (Kasir / CS), dan Admin.
Rencana lengkap per fase ada di [PLANNING.md](PLANNING.md).

Stack: Electron 45 · Vue 3 · Pinia · electron-vite · node-postgres · electron-builder (NSIS) · electron-updater

## Database: PostgreSQL bawaan aplikasi

Tidak perlu install PostgreSQL. Binary PostgreSQL 18 ikut di dalam installer
(`@embedded-postgres/windows-x64`, disalin ke `resources/pgsql`).

1. Di **satu** PC (mis. PC depan), buka Setup → centang **PC ini sebagai server database**,
   isi password untuk user aplikasi → **Nyalakan server & siapkan database** → Simpan.
2. Di PC Kasir / CS, isi alamat IP yang ditampilkan PC server, port, database, username,
   dan password yang sama → **Tes koneksi & siapkan database** → pilih loket → Simpan.

Yang dilakukan aplikasi di PC server:

- Data di `C:\ProgramData\AntrianCU\pgdata`, log di `C:\ProgramData\AntrianCU\postgres.log`.
- Server dinyalakan/dimatikan lewat `pg_ctl` bersama aplikasi (shutdown bersih saat keluar).
- Superuser `postgres` memakai password acak (terenkripsi DPAPI di `superuser.key`) dan hanya
  boleh login dari PC itu sendiri. User aplikasi (`antrian`) boleh login dari subnet LAN yang sama.
- Tabel dibuat otomatis oleh migrasi di `src/main/db/migrations`.

Catatan:

- Windows akan menampilkan peringatan firewall untuk `postgres` saat pertama kali — pilih
  **Izinkan** untuk jaringan Private. (Installer akan menambahkan aturan firewall di Fase 9.)
- PostgreSQL butuh **Microsoft Visual C++ Redistributable (x64)**. Jika belum ada, Setup
  menampilkan pesan yang jelas; installer akan menyertakannya di Fase 9.
- Paket binary ini tidak berisi `pg_dump`; backup dikerjakan di Fase 10.

PostgreSQL yang dipasang terpisah tetap bisa dipakai: biarkan centang server kosong dan isi IP-nya.

## Suara panggilan

Panggilan dirangkai dari rekaman **per kata**. Bilangan 12–99 memakai rekaman bilangan utuh bila
ada (lebih natural), kalau tidak dirangkai dari kata.
Contoh: A023 ke Kasir 1 → `bel · nomor-antrean · a · 23 · silakan-menuju · kasir · satu`;
B065 → `… · b · enam · puluh · lima · …`.

**Sumber rekaman: folder `audio/`** — suara ElevenLabs (voice "Antrian", model Eleven v4, stability 0.5,
similarity 0.75, MP3 44.1 kHz): `1.mp3`…`99.mp3`, `nol`, `A.mp3`…`H.mp3`, `nomor antrian.mp3`,
`silahkan-menuju.mp3`, `kasir.mp3`, `divisi-kredit.mp3`, `cs.mp3`, …, plus `bell.wav`. Rekaman lama
ada di `audio-lama/`. Setelah mengganti/menambah rekaman, jalankan:

```bash
powershell -ExecutionPolicy Bypass -File scripts/import-audio.ps1
```

Skrip memotong hening awal/akhir, menyamakan volume, dan menulis hasilnya ke `resources/audio`
(ikut installer). Pemetaan tujuan ada di skrip: layanan Setor (`kasir`) → "Kasir", layanan Kredit
(`customer-service`) → "Divisi Kredit", layanan CS untuk pengaduan / rekening koran (`cs`) →
"Customer Service". Belum ada rekaman: huruf I–Z (bila ada layanan baru).

Rekaman khusus satu PC Display: Setup → Suara panggilan → **Buka folder rekaman**
(`C:\ProgramData\AntrianCU\audio`, berisi `DAFTAR-FILE.txt`); file di sana menimpa suara bawaan.
Setup → **Tes suara** memutar contoh panggilan; daftar kata bisa diputar satu per satu.

## Memasang & memperbarui (Fase 9)

**Membuat installer** (di PC development, butuh internet saat pertama kali):

```bash
npm run build:win     # hasil di dist/: antrian-cu-<versi>-setup.exe, .blockmap, latest.yml
```

Opsional: taruh `vc_redist.x64.exe` (Microsoft Visual C++ Redistributable x64) di `build/vcredist/`
sebelum build — installer akan memasangnya sendiri bila belum ada di PC (dibutuhkan `postgres.exe`).
Tanpa file itu, installer hanya memberi peringatan.

**Pasang di tiap PC:** jalankan `…-setup.exe` sebagai administrator. Installer menambahkan aturan
firewall (jaringan **Private** saja): `postgres.exe` TCP 5432 dan aplikasi untuk server pembaruan
TCP 8080; keduanya dihapus saat uninstall. Setelah itu buka aplikasi dan atur peran lewat Setup.

**Merilis pembaruan:**
1. Naikkan `version` di `package.json`, lalu `npm run build:win`.
2. Salin **tiga file** dari `dist/` (`…-setup.exe`, `…-setup.exe.blockmap`, `latest.yml`) ke folder
   `C:\ProgramData\AntrianCU\updates` di **PC server**.
3. Selesai. PC server menyajikan folder itu lewat HTTP port 8080; setiap PC mengecek 30 detik setelah
   start dan tiap 4 jam, mengunduh di latar belakang, dan memasangnya **saat aplikasi ditutup**.
   Setup → *Pembaruan aplikasi* menampilkan status dan tombol *Pasang sekarang*.

Alamat pembaruan otomatis = alamat server database di Setup (`http://<IP server>:8080/`), jadi tidak
ada yang perlu diatur. Pembaruan hanya berjalan di aplikasi terpasang, bukan di `npm run dev`.
Tanpa tanda tangan kode: Windows SmartScreen akan memperingatkan saat pemasangan pertama (wajar
untuk pemakaian internal). Pasang pembaruan di server **di luar jam layanan** — semua loket terputus
selama server dimulai ulang.

## Development

```bash
npm install
npm run dev        # jalankan dengan hot reload
npm run typecheck
npm test           # tes integrasi antrian (menyalakan PostgreSQL sementara sendiri)
npm run build:win  # installer NSIS di folder dist/
```

Saat development, centang **PC ini sebagai server database** di Setup — PostgreSQL asli langsung
jalan di PC development tanpa instalasi apa pun.

Saat pertama jalan, layar **Setup** muncul untuk memilih peran PC dan alamat server.
Buka lagi kapan saja dengan `Ctrl+Shift+F12`. Konfigurasi tersimpan di
`%APPDATA%\antrian-cu\config.json` (password dienkripsi DPAPI Windows).

## Struktur

```
src/main/       proses utama: config, db (pool, migrasi, server bawaan), queue (logika antrian),
                ipc, jendela per peran
src/preload/    jembatan aman window.api (contextIsolation, sandbox)
src/renderer/   Vue 3 + Pinia: views/ Setup, Display, Caller, Admin
src/shared/     tipe & kontrak IPC yang dipakai bersama
test/           tes integrasi (vitest) terhadap PostgreSQL asli
```

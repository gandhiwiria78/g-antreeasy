# Planning — Aplikasi Antrian CU (LAN)

Stack: Electron 45 · Vue 3 · Pinia · electron-vite · node-postgres · electron-builder (NSIS) · electron-updater

## Kebutuhan

1. PC di depan (dekat pintu): tampilan fullscreen nomor antrian + tombol ambil/cetak nomor.
2. Kasir: panggil nomor antrian untuk anggota setor.
3. Kredit / CS: panggil nomor antrian untuk konsultasi.
4. Saat dipanggil, speaker di PC depan memanggil dengan rekaman suara per kata.
5. Setelah cetak, tampilan otomatis lanjut ke nomor baru; dicetak di printer struk thermal.
6. Semua PC terhubung dan berkomunikasi lewat LAN saja.

## Arsitektur

- **Satu aplikasi, banyak peran.** Satu installer; saat pertama jalan tiap PC dipilih perannya:
  `DISPLAY` (PC depan: ambil tiket + layar + speaker), `CALLER` (Kasir / CS), `ADMIN`.
- **PostgreSQL sebagai pusat** di satu PC server (IP statis). Semua app konek via `node-postgres`.
  PostgreSQL 18 **ikut di paket aplikasi**: di Setup, satu PC dicentang "PC ini sebagai server
  database" dan aplikasi menjalankan/mematikan server itu sendiri (lewat `pg_ctl`).
- **Realtime pakai `LISTEN/NOTIFY` Postgres** — tidak perlu server WebSocket terpisah.
- `pg` hanya di **main process**; renderer (Vue) akses lewat `preload` + `contextBridge`
  (`contextIsolation: true`, `nodeIntegration: false`).

```
                    ┌──────────────────────────┐
                    │  PC SERVER (IP statis)   │
                    │  PostgreSQL + folder     │
                    │  update (HTTP)           │
                    └────────────┬─────────────┘
                                 │ LAN (switch)
        ┌────────────────────────┼────────────────────────┐
┌───────┴────────┐      ┌────────┴───────┐       ┌────────┴───────┐
│ PC DEPAN       │      │ PC KASIR       │       │ PC CS / KREDIT │
│ role: DISPLAY  │      │ role: CALLER   │       │ role: CALLER   │
│ fullscreen +   │      │ layanan: Setor │       │ layanan: Kredit│
│ tombol ambil   │      │ Panggil/Ulang/ │       │ Panggil/Ulang/ │
│ printer struk  │      │ Lewati/Selesai │       │ Lewati/Selesai │
│ speaker        │      └────────────────┘       └────────────────┘
└────────────────┘
Kasir tekan PANGGIL → UPDATE tiket + NOTIFY 'queue_events'
  → PC Depan terima event → layar highlight + putar suara
```

---

## Fase 0 — Persiapan & keputusan
- Hardware: PC server (idealnya terpisah dari kiosk, pakai UPS), printer thermal 58/80 mm + driver
  Windows, speaker aktif, layar sentuh / tombol di PC depan.
- Tidak perlu install PostgreSQL terpisah (sudah bawaan aplikasi, mode server di Setup).
- Jaringan: IP statis PC server, firewall buka port 5432 hanya untuk subnet LAN.
- Aturan bisnis: prefix `A` = Setor/Kasir, `B` = Kredit/CS; reset nomor harian; format `A001`;
  cara baca nomor "A dua puluh tiga".
- Rekam suara per kata (satu orang, satu sesi, trim hening, normalisasi volume):
  `bel, nomor-antrian, silakan-menuju, kasir, customer-service, loket, a, b, …,
  nol…sembilan, sepuluh, sebelas, belas, puluh, seratus, ratus`.

## Fase 1 — Fondasi proyek
- Scaffold `electron-vite` + Vue 3 + Pinia + Vue Router (route per peran).
- Struktur:
  ```
  src/main/      db/ (pool, migrations), services/, ipc/, config.ts
  src/preload/   index.ts → window.api
  src/renderer/  views/ (Display, Caller, Admin, Setup), stores/, components/
  src/shared/    tipe yang dipakai main, preload, dan renderer
  resources/audio/
  ```
- Konfigurasi lokal per PC di `userData/config.json` (peran, host DB, loket, printer).
  Password DB dienkripsi dengan `safeStorage`.
- Layar **Setup** pertama kali: pilih peran, alamat DB, tes koneksi.
- Runner migrasi SQL (file bernomor + tabel `schema_migrations`, dikunci advisory lock).
- ✅ Selesai, termasuk **server PostgreSQL bawaan** (`src/main/db/server.ts`): initdb otomatis,
  start/stop via `pg_ctl`, superuser hanya lokal, user aplikasi boleh dari subnet LAN.

## Fase 2 — Database & logika inti antrian
Tabel: `services`, `counters`, `tickets`, `daily_counters`, `call_logs`, `users`, `settings`.

Penomoran aman race condition:
```sql
INSERT INTO daily_counters (service_id, day, last_number) VALUES ($1, current_date, 1)
ON CONFLICT (service_id, day) DO UPDATE SET last_number = daily_counters.last_number + 1
RETURNING last_number;
```

Panggil berikutnya aman (dua kasir klik bersamaan):
```sql
UPDATE tickets SET status='called', counter_id=$2, called_at=now()
WHERE id = (SELECT id FROM tickets
            WHERE service_id=$1 AND status='waiting' AND day=current_date
            ORDER BY number FOR UPDATE SKIP LOCKED LIMIT 1)
RETURNING *;
```

Status: `waiting → called → serving → done` (+ `skipped` / `no_show`). Semua aksi dicatat di `call_logs`.

✅ Selesai — `src/main/queue/service.ts` + IPC `window.api.queue.*` (peran dicek di main):
- Ambil nomor (`takeTicket`), panggil berikutnya (`callNext`, otomatis menyelesaikan tiket
  aktif loket), panggil tiket tertentu / yang dilewati (`callTicket`), panggil ulang, mulai
  layani, selesai, lewati, daftar tiket dilewati, dan `getSnapshot` (state lengkap hari ini).
- Setiap aksi satu transaksi; event `pg_notify('queue_events', …)` ikut di transaksi itu
  (siap dipakai Fase 3). Satu tiket aktif per loket dijaga unique index (migrasi 002).
- Tes integrasi `npm test` (16 tes) terhadap PostgreSQL asli, termasuk 100 ambil nomor
  bersamaan dan 40 panggilan bersamaan dari dua kasir.

## UX — Design system (Stitch) ✅
Diterapkan dari `stitch_antrian_cu_design_system.zip` (DESIGN.md), dengan koreksi:
- Warna mengikuti DESIGN.md: layanan A biru, B oranye, status dipanggil amber (prototipe Stitch
  sempat menampilkan nomor Kasir dengan warna oranye).
- Semua aset lokal (Tailwind 4 via Vite, font @fontsource, ikon lucide) — tidak ada CDN.
- Elemen yang tidak cocok untuk layar publik dihapus (tombol F11, ikon akun, badge kiosk mode).
- Layar Display didesain tetap 1920×1080 dan diskalakan otomatis ke ukuran TV (mis. 1366×768).

Layar: Display + kios (promo slide lokal, "Sedang dipanggil", kartu loket, tombol ambil tiket,
modal tiket), Konsol Kasir/CS (F1 panggil, F2 ulang, F3 layani, F4 selesai, F8 lewati +
konfirmasi, daftar dilewati, riwayat), Setup, Admin (ringkasan).
Media promo: `C:\ProgramData\AntrianCU\media` (gambar 8 detik, video tanpa suara).
Panel promo dikunci tepat 16:9 (1360×765 di panggung 1920×1080) agar video/gambar 1920×1080
tampil penuh; teks berjalan dipindah ke top bar agar tidak menutupi video.
Gambar latar layar depan (opsional): Setup → Media → "Pilih gambar…" → disalin ke
`C:\ProgramData\AntrianCU\background.<jpg|png|webp>`; menutupi seluruh layar (termasuk sisi kosong
bila rasio TV bukan 16:9), top bar menjadi kaca semi-transparan.
Data tambahan (migrasi 003): nama CU, keterangan layanan/loket, riwayat panggilan dari log.
Menunggu fase lain: nama petugas (login, Fase 7), cetak struk sungguhan (Fase 5), suara (Fase 6),
update realtime (Fase 3 ✅).

## Fase 3 — Realtime LAN
- Satu koneksi khusus `LISTEN queue_events` di main; aksi kirim `pg_notify('queue_events', json)`;
  main forward ke renderer via `webContents.send`.
- Reconnect otomatis (backoff); setelah reconnect **ambil ulang state penuh** (NOTIFY yang
  terlewat tidak bisa di-replay).
- Indikator koneksi di semua layar.

✅ Selesai:
- `src/main/queue/listener.ts`: koneksi LISTEN khusus + heartbeat `SELECT 1` tiap 5 detik
  (batas 4 detik) sehingga kabel LAN dicabut terdeteksi, bukan hanya server mati.
- `src/main/db/index.ts`: supervisor — gagal konek awal / putus → sambung ulang penuh
  (server bawaan bila PC ini server → pool → migrasi → LISTEN) dengan backoff 1-2-4-8-10 detik.
  Jendela tampil segera; koneksi berjalan di latar.
- Renderer: polling diganti event; snapshot diambil ulang tiap event, saat tersambung kembali
  (resync), dan pengaman tiap 30 detik (pergantian hari). Saat terputus tombol Kasir/CS dan
  tombol ambil tiket nonaktif, banner + pill menampilkan "menyambung ulang".
- Teruji: tes listener (event, diputus server, kabel dicabut via proxy, stop) dan e2e Electron:
  latensi Kasir → Display ±15–25 ms; listener display diputus → tampil benar ±1,2 detik;
  PC server dimatikan → Kasir terputus ±3 detik, pulih otomatis saat server menyala;
  PC Kasir menyala sebelum server → tersambung sendiri setelah server menyusul.

## Fase 4 — Modul Display & Ambil Tiket (PC depan)
- `BrowserWindow` `kiosk: true`, tidak bisa ditutup; keluar via shortcut rahasia + PIN admin.
- Layout: panel "sedang dipanggil" per loket, tombol besar Ambil Antrian Setor / Kredit,
  nomor berikutnya, jam, running text.
- Setelah cetak, layar langsung update nomor berikutnya; debounce tombol ±2 detik.
- Opsional 2 monitor (`screen.getAllDisplays()`): layar sentuh tiket + TV display.
- Auto-start saat Windows nyala (`app.setLoginItemSettings`).

✅ Selesai (bersama UX): layar display + kios. Tambahan Fase 4:
- Auto-start (opsi di Setup, aktif di build terpasang).
- PIN admin (opsional, 4–8 angka, hash scrypt): membuka Setup dari layar peran lewat
  Ctrl+Shift+F12 atau **tekan lama logo 3 detik** (layar sentuh) → keypad PIN; 5x salah →
  terkunci 1 menit; dialog tertutup sendiri setelah 30 detik.
- Menutup jendela PC server / layar depan (X, Alt+F4) meminta konfirmasi.
- Tombol "Keluar aplikasi" di Setup.

## Fase 5 — Cetak struk thermal
- Jendela tersembunyi berisi template HTML 58/80 mm → `webContents.print({ silent: true, deviceName })`.
- Isi: logo CU, nomor besar, layanan, tanggal/jam, sisa antrian, ucapan.
- Admin: pilih printer (`getPrintersAsync()`) + tombol cetak tes.
- Alternatif ESC/POS raw (`node-thermal-printer`) hanya bila perlu (native module).

✅ Selesai (`src/main/print.ts`, `views/PrintView.vue`):
- Jendela cetak tersembunyi dipakai ulang; panjang kertas = tinggi isi struk (tanpa sisa kosong).
- Struk hitam-putih 58 / 80 mm: nama CU, nomor besar, layanan, jumlah di depan, tanggal & jam.
- Setup: pilih printer (default "tidak mencetak"), lebar kertas, tombol Cetak tes.
- Kios: modal "Mencetak…" → "Silakan ambil tiket"; bila gagal (mis. printer tidak ditemukan)
  nomor tetap sah dan ditampilkan besar 9 detik + pesan untuk petugas.
- Uji tanpa printer: `ANTRIAN_PRINT_PDF_DIR=<folder>` → struk ditulis ke PDF.
- Belum diuji di printer thermal fisik (perlu dicoba di lokasi: driver, auto-cut, kualitas).

## Fase 6 — Suara panggilan per kata
- `numberToWords(123)` → `['seratus','dua','puluh','tiga']` (kasus `sepuluh/sebelas/belas/seratus`).
- Playlist: `bel → nomor-antrian → a → seratus → dua → puluh → tiga → silakan-menuju → kasir → satu`.
- Antrian audio FIFO supaya panggilan bersamaan tidak tumpang tindih.
- Preload semua file; putar via Web Audio API dengan jeda yang bisa diatur.

✅ Selesai:
- `src/shared/speech.ts`: angka 0–9999 → kata (sepuluh/sebelas/belas/seratus/seribu) + urutan
  panggilan; 26 tes unit (setiap angka 0–9999 dijamin punya file kata).
- `src/renderer/src/lib/announcer.ts`: kata-kata dijadwalkan menyambung (jeda 60 ms), antrean FIFO
  antar panggilan (jeda 0,7 dtk), panggilan ganda tiket yang sama selagi antre digabung.
- Hanya PC Display yang bersuara; dipicu event realtime `ticket.called` / `ticket.recalled`.
- File suara: rekaman sendiri di `C:\ProgramData\AntrianCU\audio` (WAV/MP3/OGG/M4A) menimpa suara
  bawaan `resources/audio`. Setup: Tes suara, Buka folder rekaman (+ DAFTAR-FILE.txt), status &
  putar per kata.
- **Rekaman asli** dari folder `audio/` diimpor dengan `scripts/import-audio.ps1` ke
  `resources/audio` (hening dipotong, volume disamakan −18 dB, Opus). Bilangan 12–64 memakai
  rekaman utuh; 65–99 & ratusan dirangkai per kata. Tujuan: Setor → "teller", Kredit → "meja".
  Belum ada: nol, seribu, ribu, huruf I–Z (tidak dibutuhkan untuk pemakaian saat ini).
- Teruji e2e: Kasir & CS panggil bersamaan → diputar bergantian tanpa tumpang tindih; latensi
  ±20 ms; panggil ulang; rekaman sendiri menimpa bawaan.

## Fase 7 — Modul Pemanggil (Kasir & CS)
✅ Login petugas (`src/main/users.ts`, `OperatorLogin.vue`, Admin → Petugas): akun OPERATOR dengan
kata sandi scrypt; sesi di memori PC pemanggil; salah 5× → terkunci 60 detik; akun dinonaktifkan →
sesi langsung berakhir. Selama belum ada akun aktif, pemanggil jalan tanpa login (tanpa nama).
`user_id` tercatat di tiket & `call_logs`; laporan ada tabel per petugas dan kolom Petugas di CSV.
Loket tetap dipilih di Setup (bukan saat login).
- (rencana awal) Login operator → pilih loket.
- Tombol: Panggil Berikutnya, Panggil Ulang, Lewati, Selesai, (opsional) panggil nomor tertentu.
- Info sisa antrian, nomor yang dilayani, lama layanan.
- Shortcut keyboard (F1–F4); mode ringkas always-on-top.

## Fase 8 — Admin & laporan

✅ Sebagian — **Identitas CU** (Setup → Identitas CU, berlaku semua PC; `src/main/branding.ts`):
- Nama CU (maks 32), subjudul/cabang (maks 60), teks berjalan (maks 240) di tabel settings.
- Logo: PNG/JPG/WebP ≤ 2 MB, minimal 256×256 px, persegi (rasio maks 1 : 1,25); diubah otomatis
  ke PNG 256×256 transparan. Tampil di top bar semua PC, panel sambutan, dan struk (hitam-putih).
- Perubahan dikabarkan lewat NOTIFY `app_events` → semua PC berganti dalam ±0,1 detik.
  Snapshot hanya membawa versi logo; data logo diambil terpisah saat versinya berubah.
- ✅ CRUD layanan & loket (Admin; `src/main/admin.ts`): tambah/ubah/nonaktif, urutan tombol, prefix
  terkunci bila sudah ada tiket hari ini, loket yang sedang melayani tidak bisa dinonaktifkan.
- ✅ Reset antrean hari ini (`src/main/report.ts`): tiket belum selesai ditutup sebagai batal; nomor
  tidak diulang agar kode tiket hari ini tetap unik.
- ✅ Laporan (`ReportPanel.vue`): tiket per layanan & loket, rata-rata tunggu & layanan, rentang
  tanggal; ekspor CSV rincian tiket (pemisah `;`, BOM, untuk Excel Indonesia).
- ✅ CRUD user (Admin → Petugas) — lihat Fase 7.

## Fase 9 — Packaging & auto-update

✅ Selesai (installer berhasil dibangun; belum diuji pasang di PC bersih):
- `npm run build:win` → `dist/antrian-cu-<versi>-setup.exe` + `latest.yml` (NSIS perMachine).
- `build/installer.nsh`: aturan firewall Private untuk `postgres.exe` (5432) dan server pembaruan
  (8080), dihapus saat uninstall; memasang VC++ Redistributable bila ada di `build/vcredist/`,
  bila tidak ada → peringatan.
- `src/main/updateServer.ts`: PC server menyajikan `C:\ProgramData\AntrianCU\updates` lewat HTTP
  (hanya GET/HEAD, Range, aman dari path traversal). `src/main/updater.ts`: cek 30 detik setelah
  start + tiap 4 jam, unduh di latar, pasang saat ditutup; Setup → Pembaruan aplikasi untuk
  status & "Pasang sekarang". Alamat sumber = host database di Setup, port 8080.
- Panduan rilis di README ("Memasang & memperbarui").

Rencana awal:
- `electron-builder` NSIS (`oneClick: false`).
- `electron-updater` provider `generic` → HTTP server di PC server LAN
  (mis. `http://192.168.1.10:8080/updates/`).
- Download di background, pasang saat tutup hari / konfirmasi.
- Tanpa code signing → peringatan SmartScreen (wajar untuk internal).
- Installer: tambah aturan firewall untuk `resources\pgsql\bin\postgres.exe` (jaringan Private)
  dan sertakan Microsoft Visual C++ Redistributable x64 (dibutuhkan `postgres.exe`).

## Fase 10 — Uji coba & go-live

✅ Disiapkan (uji dengan perangkat sungguhan menunggu — lihat `UJI-COBA.md`):
- Backup logis tanpa `pg_dump` (`src/main/backup.ts`): JSON terkompres semua tabel, otomatis sekali
  sehari di PC server (14 terbaru disimpan) + manual & **pemulihan** dari Admin → Cadangan data
  (ketik PULIHKAN; backup pengaman dibuat dulu; satu transaksi, gagal = data lama utuh).
- Tes beban & gangguan (`test/stress.test.ts`): 300 klik bersamaan, hari kerja penuh dengan 4 loket
  paralel + pengambilan nomor, koneksi diputus paksa, transaksi menggantung.
- `UJI-COBA.md`: daftar uji gangguan perangkat (LAN, server, printer), backup, UAT paralel, go-live.

Rencana awal:
- Simulasi: klik bersamaan, cabut LAN, restart server, printer habis kertas.
- Backup harian. Paket binary bawaan tidak berisi `pg_dump`: sertakan `pg_dump.exe` dari
  distribusi resmi PostgreSQL 18 ke `resources/pgsql/bin`, atau ekspor via aplikasi.
- UAT 1–2 hari paralel dengan cara lama, lalu go-live.

---

## Estimasi (1 developer)

| Fase | Isi | Estimasi |
|---|---|---|
| 0–1 | Persiapan & fondasi | ~1 minggu |
| 2–3 | DB, logika antrian, realtime | ~1 minggu |
| 4–6 | Display, printer, suara | ~1,5–2 minggu |
| 7–8 | Pemanggil & admin | ~1,5 minggu |
| 9–10 | Packaging, update, uji coba | ~1 minggu |

MVP minimum: Fase 1 → 2 → 3 → 4 → 5 → 6 → 7; admin/laporan menyusul.

**Risiko utama:** PC server mati (atau aplikasi di PC server ditutup) = sistem berhenti.
Mitigasi: UPS, server di PC stabil, auto-start aplikasi saat Windows nyala, reconnect otomatis
di semua klien.

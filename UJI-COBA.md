# Uji coba & go-live

Bagian yang bisa diotomatisasi sudah dicakup `npm test` (88+ tes, termasuk beban dan koneksi
diputus paksa). Dokumen ini untuk yang butuh perangkat sungguhan. Centang saat selesai dan catat
hasil di kolom Catatan.

## A. Sebelum mulai

| ✓ | Cek | Cara |
|---|-----|------|
| ☐ | Installer terpasang di semua PC (server, depan, tiap loket, admin) | `…-setup.exe` sebagai administrator |
| ☐ | Versi sama di semua PC | Setup → Pembaruan aplikasi |
| ☐ | Firewall: PC loket bisa konek ke server | Setup → *Tes koneksi* |
| ☐ | Visual C++ Redistributable terpasang di PC server | Server bisa dinyalakan dari Setup |
| ☐ | Layanan & loket sesuai kantor | Admin → Layanan / Loket |
| ☐ | Akun petugas dibuat, tiap petugas bisa masuk | Admin → Petugas |
| ☐ | Nama CU, logo, teks berjalan benar | Setup → Identitas CU |
| ☐ | PIN admin diatur di PC depan | Setup → Keamanan |
| ☐ | Auto-start Windows aktif di PC depan & server | Restart PC, aplikasi terbuka sendiri |
| ☐ | Suara terdengar jelas di PC depan | Setup → Tes suara |

## B. Skenario gangguan (lakukan satu per satu)

Mulai dari kondisi normal: 1 tiket menunggu di tiap layanan, satu loket sedang memanggil.

| ✓ | Gangguan | Yang harus terjadi | Catatan |
|---|----------|--------------------|---------|
| ☐ | **Cabut kabel LAN PC loket** 30 detik, colok lagi | Dalam ±5 detik muncul bar "Terputus dari server", tombol nonaktif. Setelah dicolok tersambung sendiri dan tombol aktif; tiket yang sedang dilayani tidak hilang | |
| ☐ | **Cabut LAN PC depan** | Tombol ambil tiket menyatakan terputus (tidak mencetak nomor palsu). Pulih sendiri setelah dicolok | |
| ☐ | **Tutup aplikasi di PC server** lalu buka lagi | Semua loket terputus lalu tersambung sendiri dalam hitungan detik setelah server nyala. Nomor tiket **tidak mengulang** dari 001 | |
| ☐ | **Matikan paksa PC server** (cabut listrik), nyalakan lagi | Aplikasi terbuka sendiri, data kemarin utuh, antrean hari itu tetap ada | |
| ☐ | **Kertas printer habis** lalu ambil tiket | Layar menampilkan nomor dan peringatan cetak gagal; **nomor tetap sah** dan bisa dipanggil. Setelah kertas diisi, tiket berikutnya tercetak | |
| ☐ | **Printer dimatikan / kabel USB dicabut** | Sama seperti di atas; tidak ada layar macet | |
| ☐ | **Klik ambil nomor cepat berkali-kali** (anggota tidak sabar) | Satu klik = satu nomor; tombol memberi jeda singkat | |
| ☐ | **Dua kasir menekan Panggil bersamaan** | Setiap kasir mendapat nomor berbeda | |
| ☐ | **Petugas tidak masuk (belum login)** | Layar login muncul, tombol panggil tidak bisa dipakai | |
| ☐ | **Akun petugas dinonaktifkan** saat sedang masuk | Petugas langsung diminta masuk lagi pada aksi berikutnya | |
| ☐ | **Salah kata sandi 5×** | Akun terkunci 60 detik di PC itu | |
| ☐ | **Tutup aplikasi layar depan** (Alt+F4) | Muncul konfirmasi "Tutup aplikasi antrean?" | |

## C. Backup & pemulihan

| ✓ | Cek | Cara |
|---|-----|------|
| ☐ | Backup otomatis terbentuk di PC server | `C:\ProgramData\AntrianCU\backup` berisi `antrian-<tanggal>.json.gz` (1 menit setelah server tersambung) |
| ☐ | Backup manual dari PC Admin | Admin → Cadangan data → *Cadangkan sekarang* |
| ☐ | **Latihan pemulihan di PC uji (bukan data asli)** | Buat beberapa tiket → backup → ubah data → *Pulihkan* → data kembali; backup "Sebelum pemulihan" ikut tersimpan |
| ☐ | Salinan backup di luar PC server | Salin folder `backup` ke flashdisk / PC lain tiap minggu |

## D. UAT paralel dengan cara lama (1–2 hari)

1. Jalankan sistem baru berdampingan dengan cara lama; cara lama tetap jadi acuan resmi.
2. Setiap sore: **Admin → Laporan** hari itu, bandingkan jumlah tiket dengan catatan manual.
3. Catat keluhan petugas dan anggota (suara terlalu cepat/pelan, tulisan kecil, urutan tombol).
4. Cek **rata-rata tunggu** di laporan masuk akal dibanding kenyataan.
5. Hari terakhir: ekspor CSV dan periksa di Excel.

Lolos bila: tidak ada tiket hilang/ganda, tidak ada panggilan salah loket, dan petugas mau
memakainya tanpa dibantu.

## E. Go-live

| ✓ | Langkah |
|---|---------|
| ☐ | Backup manual terakhir sebelum hari pertama |
| ☐ | **Reset antrean** (Admin → Laporan) agar bersih dari tiket uji |
| ☐ | Hapus petugas uji (nonaktifkan) dan pastikan nama petugas asli sudah terdaftar |
| ☐ | Pastikan semua PC menyala dan terhubung (lampu hijau di bar atas) |
| ☐ | Petugas siaga di PC depan hari pertama |
| ☐ | Kontak darurat & cara kembali ke nomor manual (kertas) ditempel di meja |

**Rencana mundur:** bila ada masalah besar, kembali ke nomor antrean manual; data yang sudah
tercatat tetap aman di server dan bisa dibuka lagi setelah diperbaiki.

## F. Setelah go-live

- Minggu pertama: periksa laporan harian dan folder backup tiap pagi.
- Pasang pembaruan hanya **di luar jam layanan** (lihat README → Memasang & memperbarui).
- Rapat singkat minggu ke-2 untuk menampung masukan petugas.

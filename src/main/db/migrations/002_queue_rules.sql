-- Aturan inti antrian.

-- Satu loket hanya boleh punya satu tiket aktif (dipanggil / dilayani) per hari.
-- Menjadi pengaman terakhir bila dua aksi di loket yang sama lolos bersamaan.
CREATE UNIQUE INDEX tickets_one_active_per_counter
  ON tickets (counter_id, day)
  WHERE status IN ('called', 'serving');

-- Tampilan display & laporan harian membaca tiket per hari per status.
CREATE INDEX tickets_day_status_idx ON tickets (day, status);
CREATE INDEX tickets_called_at_idx ON tickets (day, called_at DESC) WHERE called_at IS NOT NULL;

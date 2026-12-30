-- Informasi tampilan: keterangan layanan & loket, identitas CU.

ALTER TABLE services ADD COLUMN description text;
ALTER TABLE counters ADD COLUMN description text;

UPDATE services SET description = 'Setor tunai, tabungan & penarikan' WHERE code = 'SETOR';
UPDATE services SET description = 'Konsultasi pinjaman & layanan anggota' WHERE code = 'KREDIT';

-- Riwayat panggilan di display dibaca dari log (panggil & panggil ulang).
CREATE INDEX call_logs_created_idx ON call_logs (created_at DESC) WHERE action IN ('call', 'recall');

INSERT INTO settings (key, value) VALUES
  ('org_name', '"Credit Union"'),
  ('org_subtitle', '"Kantor Pelayanan Anggota"')
ON CONFLICT (key) DO NOTHING;

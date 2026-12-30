-- Layanan dipisah tiga: Setor (A) → Kasir, Kredit (B) → Divisi Kredit untuk pengajuan pinjaman,
-- Customer Service (C) untuk pengaduan & permintaan rekening koran.

UPDATE services
   SET name = 'Divisi Kredit', description = 'Pengajuan & konsultasi pinjaman'
 WHERE code = 'KREDIT';

-- Loket bawaan layanan Kredit dulu bernama 'CS 1'; nama itu kini milik loket Customer Service.
UPDATE counters
   SET name = 'Kredit 1'
 WHERE name = 'CS 1' AND service_id = (SELECT id FROM services WHERE code = 'KREDIT');

INSERT INTO services (code, prefix, name, audio_key, sort_order, description) VALUES
  ('CS', 'C', 'Customer Service', 'cs', 3, 'Pengaduan & permintaan rekening koran')
ON CONFLICT DO NOTHING;

INSERT INTO counters (service_id, number, name)
SELECT id, 1, 'CS 1' FROM services WHERE code = 'CS'
ON CONFLICT DO NOTHING;

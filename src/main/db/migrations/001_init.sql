-- Skema awal antrian CU.

CREATE TABLE services (
  id          serial PRIMARY KEY,
  code        text    NOT NULL UNIQUE,          -- 'SETOR', 'KREDIT'
  prefix      text    NOT NULL UNIQUE CHECK (prefix ~ '^[A-Z]$'),
  name        text    NOT NULL,
  audio_key   text    NOT NULL,                 -- file suara tujuan: 'kasir', 'customer-service'
  sort_order  int     NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true
);

CREATE TABLE counters (
  id          serial PRIMARY KEY,
  service_id  int     NOT NULL REFERENCES services(id),
  number      int     NOT NULL,                 -- Kasir 1, Kasir 2, ...
  name        text    NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  UNIQUE (service_id, number)
);

CREATE TABLE users (
  id            serial PRIMARY KEY,
  username      text    NOT NULL UNIQUE,
  full_name     text    NOT NULL,
  password_hash text    NOT NULL,
  role          text    NOT NULL CHECK (role IN ('ADMIN', 'OPERATOR')),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Penomoran harian per layanan (INSERT ... ON CONFLICT DO UPDATE ... RETURNING).
CREATE TABLE daily_counters (
  service_id  int  NOT NULL REFERENCES services(id),
  day         date NOT NULL,
  last_number int  NOT NULL,
  PRIMARY KEY (service_id, day)
);

CREATE TABLE tickets (
  id          bigserial PRIMARY KEY,
  service_id  int  NOT NULL REFERENCES services(id),
  day         date NOT NULL DEFAULT current_date,
  number      int  NOT NULL,
  code        text NOT NULL,                    -- 'A001'
  status      text NOT NULL DEFAULT 'waiting'
              CHECK (status IN ('waiting', 'called', 'serving', 'done', 'skipped', 'no_show')),
  counter_id  int REFERENCES counters(id),
  user_id     int REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  called_at   timestamptz,
  served_at   timestamptz,
  finished_at timestamptz,
  UNIQUE (service_id, day, number)
);

CREATE INDEX tickets_waiting_idx ON tickets (service_id, day, number) WHERE status = 'waiting';

CREATE TABLE call_logs (
  id          bigserial PRIMARY KEY,
  ticket_id   bigint NOT NULL REFERENCES tickets(id),
  counter_id  int REFERENCES counters(id),
  user_id     int REFERENCES users(id),
  action      text NOT NULL CHECK (action IN ('call', 'recall', 'serve', 'finish', 'skip', 'no_show')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX call_logs_ticket_idx ON call_logs (ticket_id);

CREATE TABLE settings (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);

-- Data awal
INSERT INTO services (code, prefix, name, audio_key, sort_order) VALUES
  ('SETOR',  'A', 'Setor / Kasir',             'kasir',            1),
  ('KREDIT', 'B', 'Kredit / Customer Service', 'customer-service', 2);

INSERT INTO counters (service_id, number, name)
SELECT id, 1, CASE code WHEN 'SETOR' THEN 'Kasir 1' ELSE 'CS 1' END FROM services;

INSERT INTO settings (key, value) VALUES
  ('running_text', '"Selamat datang. Silakan ambil nomor antrian sesuai keperluan Anda."');

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  run_date TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,
  requested_sources TEXT,
  delivery_mode TEXT,
  webhook_url TEXT,
  mail_to TEXT,
  total_documents INTEGER DEFAULT 0,
  total_matches INTEGER DEFAULT 0,
  error_message TEXT
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  source TEXT NOT NULL,
  publication_date TEXT NOT NULL,
  entity TEXT,
  section TEXT,
  title TEXT NOT NULL,
  detail_url TEXT,
  pdf_url TEXT,
  local_path TEXT,
  sha256 TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(run_id, source, publication_date, title, sha256)
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,
  keyword TEXT NOT NULL,
  category TEXT,
  page_number INTEGER,
  snippet TEXT,
  confidence TEXT DEFAULT 'keyword',
  created_at TEXT NOT NULL
);

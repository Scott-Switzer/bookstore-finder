-- National bookstore directory, harvested from OpenStreetMap and Overture Maps Places.
-- Kept separate from `stores` so the curated three-city storefront data and the
-- national outreach list can evolve independently.
-- OSM data © OpenStreetMap contributors, ODbL 1.0; Overture Places records carry
-- CDLA-Permissive-2.0 or Apache-2.0 per source. A combined published database stays ODbL.

CREATE TABLE IF NOT EXISTS bookstore_directory (
  id TEXT PRIMARY KEY,
  osm_type TEXT,
  osm_id TEXT,
  name TEXT NOT NULL,
  street TEXT,
  unit TEXT,
  city TEXT,
  state TEXT,
  postcode TEXT,
  lat REAL,
  lon REAL,
  website TEXT,
  phone TEXT,
  email TEXT,
  instagram TEXT,
  facebook TEXT,
  opening_hours TEXT,
  description TEXT,
  brand TEXT,
  is_indie INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL DEFAULT 'osm',
  source_url TEXT,
  checked_at TEXT,
  enriched_at TEXT,
  email_source TEXT,
  imported_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_directory_state ON bookstore_directory (state);
CREATE INDEX IF NOT EXISTS idx_directory_state_city ON bookstore_directory (state, city);
CREATE INDEX IF NOT EXISTS idx_directory_indie ON bookstore_directory (is_indie);
CREATE INDEX IF NOT EXISTS idx_directory_email ON bookstore_directory (email);
CREATE INDEX IF NOT EXISTS idx_directory_name ON bookstore_directory (name COLLATE NOCASE);

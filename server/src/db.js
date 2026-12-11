import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SCHEMA_VERSION = 2;

export function openDb(dataDir) {
  let file = ':memory:';
  if (dataDir !== ':memory:') {
    mkdirSync(dataDir, { recursive: true });
    file = join(dataDir, 'bissen.db');
  }
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT,
      password_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      profile TEXT,                       -- JSON: Körperdaten & Ziele
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,              -- YYYY-MM-DD
      meal TEXT NOT NULL,              -- breakfast | lunch | dinner | snack
      name TEXT NOT NULL,
      brand TEXT,
      barcode TEXT,
      amount_g REAL,                   -- verzehrte Menge in g/ml
      kcal REAL NOT NULL DEFAULT 0,    -- absolute Werte für diesen Eintrag
      protein REAL NOT NULL DEFAULT 0,
      carbs REAL NOT NULL DEFAULT 0,
      fat REAL NOT NULL DEFAULT 0,
      kcal_100 REAL,                   -- Werte pro 100 g (falls bekannt)
      protein_100 REAL,
      carbs_100 REAL,
      fat_100 REAL,
      source TEXT NOT NULL DEFAULT 'manual', -- manual | off | ai
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Cache für Open-Food-Facts-Produkte (für alle Nutzer gemeinsam)
    CREATE TABLE IF NOT EXISTS foods (
      barcode TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  migrate(db);
  db.exec(`
    CREATE INDEX IF NOT EXISTS entries_user_date ON entries(user_id, date);
    CREATE TABLE IF NOT EXISTS weights (
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      kg REAL NOT NULL,
      PRIMARY KEY (user_id, date)
    );
  `);
  db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
  return db;
}

/** Bringt Datenbanken aus Version 1 (ein Nutzer, ohne Konten) auf den neuen Stand. */
function migrate(db) {
  const version = Number(getSetting(db, 'schema_version', 1));
  if (version >= SCHEMA_VERSION) return;

  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  db.exec('BEGIN');
  try {
    if (!cols('entries').includes('user_id')) {
      db.exec('ALTER TABLE entries ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE');
    }
    db.exec('DROP INDEX IF EXISTS entries_date');
    const weightCols = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='weights'").get() ? cols('weights') : [];
    if (weightCols.length && !weightCols.includes('user_id')) {
      db.exec(`
        ALTER TABLE weights RENAME TO weights_v1;
        CREATE TABLE weights (
          user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          kg REAL NOT NULL,
          PRIMARY KEY (user_id, date)
        );
        INSERT INTO weights (user_id, date, kg) SELECT NULL, date, kg FROM weights_v1;
        DROP TABLE weights_v1;
      `);
    }
    setSetting(db, 'schema_version', SCHEMA_VERSION);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Daten aus der Zeit vor den Konten (user_id NULL) gehören dem ersten Konto.
 * Wird beim Anlegen des ersten Nutzers aufgerufen.
 */
export function adoptLegacyData(db, userId) {
  db.prepare('UPDATE entries SET user_id = ? WHERE user_id IS NULL').run(userId);
  db.prepare('UPDATE weights SET user_id = ? WHERE user_id IS NULL').run(userId);
  const legacyProfile = getSetting(db, 'profile');
  if (legacyProfile) {
    db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify(legacyProfile), userId);
    db.prepare("DELETE FROM settings WHERE key = 'profile'").run();
  }
}

export function getSetting(db, key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}

export function setSetting(db, key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, JSON.stringify(value));
}

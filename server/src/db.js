import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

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

    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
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
    CREATE INDEX IF NOT EXISTS entries_date ON entries(date);

    CREATE TABLE IF NOT EXISTS weights (
      date TEXT PRIMARY KEY,
      kg REAL NOT NULL
    );

    -- Cache für Open-Food-Facts-Produkte
    CREATE TABLE IF NOT EXISTS foods (
      barcode TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  return db;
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

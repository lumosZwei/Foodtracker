import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { nodeStore } from './store.js';
import { SCHEMA_VERSION, TABLES, INDEXES } from './schema.js';

export { adoptLegacyData, getSetting, setSetting } from './schema.js';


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
  `);
  db.exec(TABLES);
  migrate(db);
  db.exec(INDEXES);
  db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
  return nodeStore(db);
}

/** Bringt Datenbanken aus Version 1 (ein Nutzer, ohne Konten) auf den neuen Stand. */
function migrate(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'schema_version'").get();
  const version = row ? Number(JSON.parse(row.value)) : 1;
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
    db.prepare("INSERT INTO settings (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
      JSON.stringify(SCHEMA_VERSION)
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

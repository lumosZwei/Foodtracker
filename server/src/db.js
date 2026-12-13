import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { nodeStore } from './store.js';
import { TABLES, INDEXES } from './schema.js';

export { getSetting, setSetting } from './schema.js';

// SQLite für die lokale Entwicklung und die Tests. In Produktion läuft D1 (siehe worker.js).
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
  db.exec(INDEXES);
  db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
  return nodeStore(db);
}

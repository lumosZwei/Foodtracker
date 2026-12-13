// Wöchentliches Backup als SQL-Datei. Wiederherstellen:
//   npx wrangler d1 execute bissen --remote --file bissen-backup.sql
// Sitzungen, Zähler und der Produkt-Cache fehlen absichtlich: sie bauen sich von selbst neu auf.
const TABLES = ['settings', 'users', 'entries', 'weights', 'workout_sets', 'activities', 'water', 'favorites', 'friends', 'push_subs'];

const sqlValue = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

export async function dumpSql(db) {
  const lines = [`-- Bissen-Backup ${new Date().toISOString()}`];
  for (const table of TABLES) {
    for (const row of await db.all(`SELECT * FROM ${table}`)) {
      const cols = Object.keys(row);
      lines.push(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((k) => sqlValue(row[k])).join(', ')});`);
    }
  }
  return lines.join('\n') + '\n';
}

/** Läuft per Cron (wrangler.jsonc): Backup in KV ablegen und alte Zeilen aufräumen. */
export async function weeklyJob(db, kv) {
  if (kv) {
    // shortcut: ein KV-Wert fasst max. 25 MiB; bei sehr vielen Nutzern auf R2 umziehen
    await kv.put(`backup-${new Date().toISOString().slice(0, 10)}.sql`, await dumpSql(db), { expirationTtl: 60 * 60 * 24 * 60 });
  }
  await db.run("DELETE FROM sessions WHERE expires_at < datetime('now')");
  await db.run('DELETE FROM rate_limits WHERE first < unixepoch() - 86400');
}

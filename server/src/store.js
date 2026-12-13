/**
 * Eine kleine, asynchrone Datenbank-Schnittstelle, damit derselbe App-Code
 * lokal und in den Tests (node:sqlite) und auf Cloudflare Workers (D1) läuft.
 *
 *   get(sql, ...params)   -> erste Zeile oder null
 *   all(sql, ...params)   -> alle Zeilen
 *   run(sql, ...params)   -> { changes }
 *   batch([{ sql, params }]) -> Zeilen je Anweisung, alles in einer Transaktion
 */

/** node:sqlite (DatabaseSync). `prepare` bleibt für Tests und Migrationen erreichbar. */
export function nodeStore(raw) {
  return {
    raw,
    prepare: (sql) => raw.prepare(sql),
    close: () => raw.close(),
    async get(sql, ...params) {
      return raw.prepare(sql).get(...params) ?? null;
    },
    async all(sql, ...params) {
      return raw.prepare(sql).all(...params);
    },
    async run(sql, ...params) {
      const r = raw.prepare(sql).run(...params);
      return { changes: Number(r.changes) };
    },
    async batch(statements) {
      raw.exec('BEGIN');
      try {
        const out = statements.map(({ sql, params = [] }) => raw.prepare(sql).all(...params));
        raw.exec('COMMIT');
        return out;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

/** Cloudflare D1 */
export function d1Store(d1) {
  const stmt = (sql, params) => (params.length ? d1.prepare(sql).bind(...params) : d1.prepare(sql));
  return {
    async get(sql, ...params) {
      return (await stmt(sql, params).first()) ?? null;
    },
    async all(sql, ...params) {
      return (await stmt(sql, params).all()).results;
    },
    async run(sql, ...params) {
      const r = await stmt(sql, params).run();
      return { changes: Number(r.meta?.changes ?? 0) };
    },
    async batch(statements) {
      if (!statements.length) return [];
      const res = await d1.batch(statements.map(({ sql, params = [] }) => stmt(sql, params)));
      return res.map((r) => r.results || []);
    },
  };
}

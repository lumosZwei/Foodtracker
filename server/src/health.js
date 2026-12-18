// Apple Health per iPhone-Kurzbefehl: Schritte, aktive kcal und Gewicht, abgesichert mit einem Schlüssel pro Konto.
import { bump, sha256, randomToken } from './auth.js';
import { r1 } from './nutrition.js';

// Additiv: nur neue Tabellen, wie bei GYM_TABLES
export const HEALTH_TABLES = `
    CREATE TABLE IF NOT EXISTS health (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      steps INTEGER,
      active_kcal INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, date)
    );
    CREATE TABLE IF NOT EXISTS health_keys (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
`;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

/** Zahl aus dem Kurzbefehl: echte Zahl oder Text wie "8.123", "412,5 kcal" (deutsches iPhone) */
export function healthNumber(v) {
  if (v === null || v === undefined || v === '') return null;
  if (Array.isArray(v)) return v.reduce((n, x) => n + (healthNumber(x) ?? 0), 0); // mehrere Proben ohne Summe
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).replace(/[^\d.,-]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, ''); // Tausenderpunkte
  s = s.replace(/,(?=\d+$)/, '.').replace(/,/g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/** Verbrannte kcal je Zeile von `entries` für Verlauf und Rangliste, nach derselben Regel wie im Tagebuch */
export const BURNED_SQL = `MAX(
  (SELECT COALESCE(SUM(kcal), 0) FROM activities a WHERE a.user_id = entries.user_id AND a.date = entries.date),
  COALESCE((SELECT active_kcal FROM health h WHERE h.user_id = entries.user_id AND h.date = entries.date), 0))`;

/** Health-Werte eines Tages für das Tagebuch */
export const healthDay = (db, userId, date) => db.get('SELECT steps, active_kcal FROM health WHERE user_id = ? AND date = ?', userId, date);

/** Ohne Anmeldung erreichbar: der Kurzbefehl schickt den Schlüssel statt eines Cookies. */
export function healthSyncRoute(app, db, onWeight) {
  app.post('/api/health/sync', async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!b || typeof b !== 'object') throw bad('JSON erwartet');
    const key = String(c.req.header('authorization') || '').replace(/^Bearer\s+/i, '') || String(b.key || '');
    const row = key && (await db.get('SELECT user_id FROM health_keys WHERE token_hash = ?', await sha256(key.trim())));
    if (!row) return c.json({ error: 'Schlüssel ungültig. Erzeug in der App unter Konto einen neuen.' }, 401);
    const userId = row.user_id;
    if ((await bump(db, `health:${userId}`, 3600)) > 60) return c.json({ error: 'Zu viele Übertragungen. Später noch mal.' }, 429);

    const date = b.date ? String(b.date).trim().slice(0, 10) : new Date().toISOString().slice(0, 10);
    if (!DATE_RE.test(date)) throw bad('Datum bitte als JJJJ-MM-TT');
    const steps = healthNumber(b.steps);
    const kcal = healthNumber(b.activeKcal);
    const kg = healthNumber(b.weightKg) || null; // 0 oder leer: heute nicht gewogen
    if (steps !== null && !(steps >= 0 && steps <= 200000)) throw bad('Schritte: 0 bis 200.000');
    if (kcal !== null && !(kcal >= 0 && kcal <= 10000)) throw bad('Aktive kcal: 0 bis 10.000');
    if (kg !== null && !(kg > 20 && kg < 400)) throw bad('Gewicht: 20 bis 400 kg');
    if (steps === null && kcal === null && kg === null) throw bad('Keine Werte gefunden (steps, activeKcal, weightKg)');

    if (steps !== null || kcal !== null) {
      // Fehlender Wert überschreibt einen vorhandenen nicht
      await db.run(
        `INSERT INTO health (user_id, date, steps, active_kcal) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, date) DO UPDATE SET steps = COALESCE(excluded.steps, steps),
           active_kcal = COALESCE(excluded.active_kcal, active_kcal), updated_at = datetime('now')`,
        userId,
        date,
        steps === null ? null : Math.round(steps),
        kcal === null ? null : Math.round(kcal)
      );
    }
    if (kg !== null) {
      await db.run(
        'INSERT INTO weights (user_id, date, kg) VALUES (?, ?, ?) ON CONFLICT(user_id, date) DO UPDATE SET kg = excluded.kg',
        userId,
        date,
        r1(kg)
      );
      await onWeight(userId);
    }
    const saved = [steps !== null && `${Math.round(steps)} Schritte`, kcal !== null && `${Math.round(kcal)} kcal`, kg !== null && `${r1(kg)} kg`];
    return c.text(`Gespeichert für ${date}: ${saved.filter(Boolean).join(', ')}`); // Klartext, damit der Kurzbefehl ihn anzeigen kann
  });
}

export function healthKeyRoutes(app, db, uid) {
  app.get('/api/health/key', async (c) => {
    const row = await db.get('SELECT 1 FROM health_keys WHERE user_id = ?', uid(c));
    const last = await db.get('SELECT MAX(updated_at) AS t FROM health WHERE user_id = ?', uid(c));
    return c.json({ exists: !!row, lastSync: last?.t ?? null });
  });

  // Neuer Schlüssel ersetzt den alten. Er wird nur gehasht gespeichert und deshalb nur jetzt einmal angezeigt.
  app.post('/api/health/key', async (c) => {
    const key = `bh_${randomToken()}`;
    await db.run(
      `INSERT INTO health_keys (user_id, token_hash) VALUES (?, ?)
       ON CONFLICT(user_id) DO UPDATE SET token_hash = excluded.token_hash, created_at = datetime('now')`,
      uid(c),
      await sha256(key)
    );
    return c.json({ key }, 201);
  });
}

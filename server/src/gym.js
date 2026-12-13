// Gym-Tracker: Sätze (Übung, Wdh., Gewicht) und Aktivitäten mit verbrannten Kalorien.
import { DEFAULT_PROFILE, r1 } from './nutrition.js';

// Additiv: nur neue Tabellen, damit Vorschau-Builds dieselbe D1-DB nutzen können.
export const GYM_TABLES = `
    CREATE TABLE IF NOT EXISTS workout_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      exercise TEXT NOT NULL COLLATE NOCASE,
      reps INTEGER NOT NULL,
      kg REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS workout_sets_user_date ON workout_sets(user_id, date);
    CREATE TABLE IF NOT EXISTS activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      type TEXT NOT NULL,
      minutes INTEGER NOT NULL,
      kcal INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS activities_user_date ON activities(user_id, date);
`;

// MET-Werte (Compendium of Physical Activities, gerundet)
export const ACTIVITY_TYPES = {
  strength: { label: 'Krafttraining', met: 5 },
  running: { label: 'Laufen', met: 9.8 },
  cycling: { label: 'Radfahren', met: 7.5 },
  swimming: { label: 'Schwimmen', met: 7 },
  hiit: { label: 'HIIT / Zirkel', met: 8 },
  walking: { label: 'Spazieren', met: 3.5 },
  yoga: { label: 'Yoga / Dehnen', met: 2.5 },
  other: { label: 'Sonstiges', met: 5 },
};

/** kcal = MET × kg × Stunden */
export const estimateKcal = (type, minutes, weightKg) => Math.round((ACTIVITY_TYPES[type]?.met ?? 5) * weightKg * (minutes / 60));

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

/** Verbrannte kcal und ob trainiert wurde, für das Tagebuch */
export async function gymDay(db, userId, date) {
  const [a, s] = await Promise.all([
    db.get('SELECT COALESCE(SUM(kcal), 0) AS kcal, COUNT(*) AS n FROM activities WHERE user_id = ? AND date = ?', userId, date),
    db.get('SELECT COUNT(*) AS n FROM workout_sets WHERE user_id = ? AND date = ?', userId, date),
  ]);
  return { burned: a.kcal, trained: a.n + s.n > 0 };
}

export function gymRoutes(app, db, uid) {
  app.get('/api/gym/day/:date', async (c) => {
    const date = c.req.param('date');
    if (!DATE_RE.test(date)) throw bad('Ungültiges Datum');
    const [sets, activities] = await Promise.all([
      db.all('SELECT * FROM workout_sets WHERE user_id = ? AND date = ? ORDER BY id', uid(c), date),
      db.all('SELECT * FROM activities WHERE user_id = ? AND date = ? ORDER BY id', uid(c), date),
    ]);
    return c.json({ date, sets, activities, burned: activities.reduce((n, a) => n + a.kcal, 0) });
  });

  app.post('/api/gym/sets', async (c) => {
    const b = await c.req.json().catch(() => ({}));
    const exercise = String(b.exercise || '').trim().slice(0, 80);
    const reps = Number(b.reps);
    const kg = Number(b.kg || 0);
    if (!DATE_RE.test(b.date || '')) throw bad('Ungültiges Datum');
    if (!exercise) throw bad('Übung fehlt');
    if (!Number.isInteger(reps) || reps < 1 || reps > 1000) throw bad('Wiederholungen: 1 bis 1000');
    if (!Number.isFinite(kg) || kg < 0 || kg > 1000) throw bad('Gewicht: 0 bis 1000 kg');
    const prev = await db.get('SELECT MAX(kg) AS kg FROM workout_sets WHERE user_id = ? AND exercise = ?', uid(c), exercise);
    const row = await db.get(
      'INSERT INTO workout_sets (user_id, date, exercise, reps, kg) VALUES (?, ?, ?, ?, ?) RETURNING *',
      uid(c),
      b.date,
      exercise,
      reps,
      r1(kg)
    );
    // Rekord nur, wenn es die Übung schon gab und das Gewicht höher ist
    return c.json({ ...row, record: prev.kg !== null && kg > 0 && kg > prev.kg }, 201);
  });

  app.delete('/api/gym/sets/:id', async (c) => {
    const r = await db.run('DELETE FROM workout_sets WHERE id = ? AND user_id = ?', Number(c.req.param('id')), uid(c));
    return r.changes ? c.body(null, 204) : c.json({ error: 'Nicht gefunden' }, 404);
  });

  app.post('/api/gym/activities', async (c) => {
    const b = await c.req.json().catch(() => ({}));
    const minutes = Number(b.minutes);
    if (!DATE_RE.test(b.date || '')) throw bad('Ungültiges Datum');
    if (!ACTIVITY_TYPES[b.type]) throw bad('Unbekannte Aktivität');
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600) throw bad('Dauer: 1 bis 600 Minuten');
    let kcal = b.kcal === undefined || b.kcal === null || b.kcal === '' ? null : Number(b.kcal);
    if (kcal === null) {
      const u = await db.get('SELECT profile FROM users WHERE id = ?', uid(c));
      const weight = (u.profile && JSON.parse(u.profile).weightKg) || DEFAULT_PROFILE.weightKg;
      kcal = estimateKcal(b.type, minutes, weight);
    }
    if (!Number.isFinite(kcal) || kcal < 0 || kcal > 5000) throw bad('kcal: 0 bis 5000');
    const row = await db.get(
      'INSERT INTO activities (user_id, date, type, minutes, kcal) VALUES (?, ?, ?, ?, ?) RETURNING *',
      uid(c),
      b.date,
      b.type,
      minutes,
      Math.round(kcal)
    );
    return c.json(row, 201);
  });

  app.delete('/api/gym/activities/:id', async (c) => {
    const r = await db.run('DELETE FROM activities WHERE id = ? AND user_id = ?', Number(c.req.param('id')), uid(c));
    return r.changes ? c.body(null, 204) : c.json({ error: 'Nicht gefunden' }, 404);
  });

  // Bisher genutzte Übungen, zuletzt trainierte zuerst, mit letztem Satz für die Schnelleingabe
  app.get('/api/gym/exercises', async (c) =>
    c.json(
      await db.all(
        `SELECT s.exercise, s.reps, s.kg, s.date FROM workout_sets s
         JOIN (SELECT MAX(id) AS id FROM workout_sets WHERE user_id = ? GROUP BY exercise) l ON l.id = s.id
         ORDER BY s.id DESC`,
        uid(c)
      )
    )
  );

  // Verlauf einer Übung: pro Trainingstag schwerster Satz, geschätztes 1RM (Epley) und Volumen
  app.get('/api/gym/exercise', async (c) => {
    const name = String(c.req.query('name') || '').trim();
    if (!name) throw bad('Übung fehlt');
    const rows = await db.all(
      `SELECT date, MAX(kg) AS kg, ROUND(MAX(kg * (1 + reps / 30.0)), 1) AS e1rm, ROUND(SUM(kg * reps)) AS volume, COUNT(*) AS sets
       FROM workout_sets WHERE user_id = ? AND exercise = ? GROUP BY date ORDER BY date DESC LIMIT 120`,
      uid(c),
      name
    );
    return c.json(rows.reverse());
  });
}

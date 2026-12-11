import { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { getSetting, setSetting } from './db.js';
import { DEFAULT_PROFILE, computeTargets, sumEntries, r1 } from './nutrition.js';
import { searchProducts, getProduct } from './off.js';
import { parseMealText, AiError } from './ai.js';

const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];

function shiftDate(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Tage in Folge mit mindestens einem Eintrag, bis einschließlich `date`.
 *  Ist `date` selbst noch leer, zählt die Serie bis gestern (sie ist dann noch nicht gerissen). */
export function computeStreak(db, date) {
  const dates = new Set(
    db.prepare('SELECT DISTINCT date FROM entries WHERE date <= ? ORDER BY date DESC LIMIT 400').all(date).map((r) => r.date)
  );
  let d = dates.has(date) ? date : shiftDate(date, -1);
  let n = 0;
  while (dates.has(d)) {
    n++;
    d = shiftDate(d, -1);
  }
  return n;
}
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function authToken(password) {
  return createHmac('sha256', password).update('bissen-session-v1').digest('hex');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

function cleanEntry(body, partial = false) {
  const e = {};
  if (!partial || body.date !== undefined) {
    if (!DATE_RE.test(body.date || '')) throw new Error('Ungültiges Datum');
    e.date = body.date;
  }
  if (!partial || body.meal !== undefined) {
    if (!MEALS.includes(body.meal)) throw new Error('Ungültige Mahlzeit');
    e.meal = body.meal;
  }
  if (!partial || body.name !== undefined) {
    const name = String(body.name || '').trim();
    if (!name) throw new Error('Name fehlt');
    e.name = name.slice(0, 160);
  }
  for (const k of ['brand', 'barcode']) {
    if (body[k] !== undefined) e[k] = body[k] ? String(body[k]).slice(0, 120) : null;
  }
  for (const k of ['amount_g', 'kcal_100', 'protein_100', 'carbs_100', 'fat_100']) {
    if (body[k] !== undefined) e[k] = num(body[k]);
  }
  for (const k of ['kcal', 'protein', 'carbs', 'fat']) {
    if (!partial || body[k] !== undefined) {
      const v = Number(body[k] ?? 0);
      if (!Number.isFinite(v) || v < 0) throw new Error(`Ungültiger Wert für ${k}`);
      e[k] = k === 'kcal' ? Math.round(v) : r1(v);
    }
  }
  if (body.source !== undefined) e.source = ['manual', 'off', 'ai'].includes(body.source) ? body.source : 'manual';
  return e;
}

export function createApp({ db, env = process.env, fetchProducts = searchProducts, fetchProduct = getProduct, parseMeal = parseMealText }) {
  const app = new Hono();
  const password = env.APP_PASSWORD || '';

  app.onError((err, c) => {
    if (err instanceof AiError) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: err.message || 'Serverfehler' }, 500);
  });

  // --- Login (nur aktiv, wenn APP_PASSWORD gesetzt ist) ---
  app.get('/api/session', (c) => {
    const ok = !password || safeEqual(getCookie(c, 'bissen_auth') || '', authToken(password));
    return c.json({ authenticated: ok, passwordRequired: !!password, aiEnabled: !!env.DEEPSEEK_API_KEY });
  });

  app.post('/api/login', async (c) => {
    const { password: given } = await c.req.json().catch(() => ({}));
    if (!password || !safeEqual(given || '', password)) return c.json({ error: 'Falsches Passwort' }, 401);
    setCookie(c, 'bissen_auth', authToken(password), {
      httpOnly: true,
      sameSite: 'Lax',
      secure: c.req.url.startsWith('https'),
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    });
    return c.json({ ok: true });
  });

  app.use('/api/*', async (c, next) => {
    if (!password) return next();
    if (safeEqual(getCookie(c, 'bissen_auth') || '', authToken(password))) return next();
    return c.json({ error: 'Nicht angemeldet' }, 401);
  });

  // --- Profil & Ziele ---
  app.get('/api/profile', (c) => {
    const profile = { ...DEFAULT_PROFILE, ...getSetting(db, 'profile', {}) };
    return c.json({ profile, targets: computeTargets(profile), configured: !!getSetting(db, 'profile') });
  });

  app.put('/api/profile', async (c) => {
    const body = await c.req.json();
    const current = { ...DEFAULT_PROFILE, ...getSetting(db, 'profile', {}) };
    const p = { ...current };
    if (['male', 'female'].includes(body.sex)) p.sex = body.sex;
    for (const k of ['age', 'heightCm', 'weightKg']) if (Number(body[k]) > 0) p[k] = Number(body[k]);
    if (body.activity) p.activity = body.activity;
    if (body.goal) p.goal = body.goal;
    if (body.kcalOverride !== undefined) p.kcalOverride = Number(body.kcalOverride) > 0 ? Number(body.kcalOverride) : null;
    if (body.macros) {
      const m = { protein: +body.macros.protein || 0, carbs: +body.macros.carbs || 0, fat: +body.macros.fat || 0 };
      if (Math.round(m.protein + m.carbs + m.fat) !== 100) return c.json({ error: 'Makros müssen zusammen 100 % ergeben' }, 400);
      p.macros = m;
    }
    setSetting(db, 'profile', p);
    return c.json({ profile: p, targets: computeTargets(p), configured: true });
  });

  // --- Tagebuch ---
  app.get('/api/day/:date', (c) => {
    const date = c.req.param('date');
    if (!DATE_RE.test(date)) return c.json({ error: 'Ungültiges Datum' }, 400);
    const entries = db.prepare('SELECT * FROM entries WHERE date = ? ORDER BY id').all(date);
    const profile = { ...DEFAULT_PROFILE, ...getSetting(db, 'profile', {}) };
    return c.json({ date, entries, totals: sumEntries(entries), targets: computeTargets(profile), streak: computeStreak(db, date) });
  });

  app.post('/api/entries', async (c) => {
    const body = await c.req.json();
    const list = Array.isArray(body) ? body : [body];
    let rows;
    try {
      rows = list.map((b) => cleanEntry(b));
    } catch (err) {
      return c.json({ error: err.message }, 400);
    }
    const created = [];
    db.exec('BEGIN');
    try {
      for (const e of rows) {
        const keys = Object.keys(e);
        const stmt = db.prepare(`INSERT INTO entries (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')}) RETURNING *`);
        created.push(stmt.get(...keys.map((k) => e[k])));
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return c.json(Array.isArray(body) ? created : created[0], 201);
  });

  app.patch('/api/entries/:id', async (c) => {
    let e;
    try {
      e = cleanEntry(await c.req.json(), true);
    } catch (err) {
      return c.json({ error: err.message }, 400);
    }
    const keys = Object.keys(e);
    if (!keys.length) return c.json({ error: 'Nichts zu ändern' }, 400);
    const row = db
      .prepare(`UPDATE entries SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ? RETURNING *`)
      .get(...keys.map((k) => e[k]), Number(c.req.param('id')));
    return row ? c.json(row) : c.json({ error: 'Nicht gefunden' }, 404);
  });

  app.delete('/api/entries/:id', (c) => {
    const r = db.prepare('DELETE FROM entries WHERE id = ?').run(Number(c.req.param('id')));
    return r.changes ? c.body(null, 204) : c.json({ error: 'Nicht gefunden' }, 404);
  });

  // Zuletzt gegessene Lebensmittel (für Schnellauswahl)
  app.get('/api/recent', (c) => {
    const rows = db
      .prepare(
        `SELECT name, brand, barcode, amount_g, kcal, protein, carbs, fat,
                kcal_100, protein_100, carbs_100, fat_100, source, MAX(id) AS last_id, COUNT(*) AS times
         FROM entries GROUP BY lower(name), coalesce(brand, '') ORDER BY last_id DESC LIMIT 30`
      )
      .all();
    return c.json(rows);
  });

  // Verlauf der letzten Tage
  app.get('/api/history', (c) => {
    const days = Math.min(Number(c.req.query('days')) || 30, 365);
    const rows = db
      .prepare(
        `SELECT date, ROUND(SUM(kcal)) AS kcal, ROUND(SUM(protein),1) AS protein, ROUND(SUM(carbs),1) AS carbs, ROUND(SUM(fat),1) AS fat
         FROM entries WHERE date >= date('now', ?) GROUP BY date ORDER BY date`
      )
      .all(`-${days} days`);
    return c.json(rows);
  });

  // --- Lebensmittel (Open Food Facts) ---
  app.get('/api/foods/search', async (c) => {
    const q = (c.req.query('q') || '').trim();
    if (q.length < 2) return c.json([]);
    try {
      return c.json(await fetchProducts(q));
    } catch (err) {
      return c.json({ error: `Suche fehlgeschlagen: ${err.message}` }, 502);
    }
  });

  app.get('/api/foods/barcode/:code', async (c) => {
    const code = c.req.param('code');
    if (!/^\d{6,14}$/.test(code)) return c.json({ error: 'Ungültiger Barcode' }, 400);
    try {
      const product = await fetchProduct(db, code);
      return product ? c.json(product) : c.json({ error: 'Produkt nicht gefunden' }, 404);
    } catch (err) {
      return c.json({ error: `Abfrage fehlgeschlagen: ${err.message}` }, 502);
    }
  });

  // --- KI (DeepSeek) ---
  app.post('/api/ai/parse', async (c) => {
    const { text } = await c.req.json().catch(() => ({}));
    if (!text || !String(text).trim()) return c.json({ error: 'Text fehlt' }, 400);
    return c.json(await parseMeal(String(text), env));
  });

  // --- Gewicht ---
  app.get('/api/weights', (c) => c.json(db.prepare('SELECT * FROM weights ORDER BY date').all()));

  app.post('/api/weights', async (c) => {
    const { date, kg } = await c.req.json();
    if (!DATE_RE.test(date || '') || !(Number(kg) > 20 && Number(kg) < 400)) return c.json({ error: 'Ungültige Eingabe' }, 400);
    db.prepare('INSERT INTO weights (date, kg) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET kg = excluded.kg').run(date, r1(kg));
    // aktuelles Gewicht ins Profil übernehmen, damit das Kalorienziel mitwandert
    const latest = db.prepare('SELECT kg FROM weights ORDER BY date DESC LIMIT 1').get();
    const profile = getSetting(db, 'profile');
    if (profile && latest) setSetting(db, 'profile', { ...profile, weightKg: latest.kg });
    return c.json({ date, kg: r1(kg) }, 201);
  });

  app.delete('/api/weights/:date', (c) => {
    db.prepare('DELETE FROM weights WHERE date = ?').run(c.req.param('date'));
    return c.body(null, 204);
  });

  // --- Export ---
  app.get('/api/export', (c) => {
    c.header('Content-Disposition', `attachment; filename="bissen-export-${new Date().toISOString().slice(0, 10)}.json"`);
    return c.json({
      exportedAt: new Date().toISOString(),
      profile: getSetting(db, 'profile'),
      entries: db.prepare('SELECT * FROM entries ORDER BY date, id').all(),
      weights: db.prepare('SELECT * FROM weights ORDER BY date').all(),
    });
  });

  return app;
}

import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { getSetting, setSetting } from './schema.js';
import { ACTIVITY, GOALS, DEFAULT_PROFILE, computeTargets, sumEntries, r1 } from './nutrition.js';
import { searchProducts, getProduct, matchProduct, saveProduct } from './off.js';
import { parseMealText, parseLabel, checkImage, AiError } from './ai.js';
import { getVapid, validEndpoint, validTimeZone, REMINDER_HOUR } from './push.js';
import {
  COOKIE,
  SESSION_DAYS,
  USERNAME_RE,
  bump,
  hits,
  createSession,
  deleteOtherSessions,
  deleteSession,
  hashPassword,
  userForToken,
  validatePassword,
  verifyPassword,
} from './auth.js';

const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
const LOGIN_MAX = 10; // Fehlversuche pro 15 Minuten
const OFF_WAIT_MS = 5000; // so lange darf das Nachschlagen die KI-Antwort höchstens aufhalten
const AI_PER_DAY = 200; // KI-Anfragen pro Nutzer und Tag, schützt das DeepSeek-Guthaben
const MAX_BATCH = 100;
const BARCODE_RE = /^\d{6,14}$/;

/** Echtes Datum im Format YYYY-MM-DD, also kein 2026-13-45 */
function isDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

function shiftDate(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Tage in Folge mit mindestens einem Eintrag, bis einschließlich `date`.
 *  Ist `date` selbst noch leer, zählt die Serie bis gestern (sie ist dann noch nicht gerissen). */
export async function computeStreak(db, userId, date) {
  const dates = new Set(
    (await db.all('SELECT DISTINCT date FROM entries WHERE user_id = ? AND date <= ? ORDER BY date DESC LIMIT 400', userId, date)).map(
      (r) => r.date
    )
  );
  let d = dates.has(date) ? date : shiftDate(date, -1);
  let n = 0;
  while (dates.has(d)) {
    n++;
    d = shiftDate(d, -1);
  }
  return n;
}

// Obergrenzen pro Eintrag, fangen Tippfehler ab
const ENTRY_MAX = { amount_g: [10000, 'Menge', 'g'], kcal: [10000, 'Kalorien', 'kcal'], protein: [2000, 'Eiweiß', 'g'], carbs: [2000, 'Kohlenhydrate', 'g'], fat: [2000, 'Fett', 'g'] };

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

function cleanEntry(body, partial = false) {
  const e = {};
  if (!partial || body.date !== undefined) {
    if (!isDate(body.date || '')) throw new Error('Ungültiges Datum');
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
    if (body[k] !== undefined) {
      e[k] = num(body[k]);
      if (e[k] !== null && !(Number.isFinite(e[k]) && e[k] >= 0)) throw new Error(`Ungültiger Wert für ${k}`);
    }
  }
  for (const k of ['kcal', 'protein', 'carbs', 'fat']) {
    if (!partial || body[k] !== undefined) {
      const v = Number(body[k] ?? 0);
      if (!Number.isFinite(v) || v < 0) throw new Error(`Ungültiger Wert für ${k}`);
      e[k] = k === 'kcal' ? Math.round(v) : r1(v);
    }
  }
  for (const [k, [max, label, unit]] of Object.entries(ENTRY_MAX)) {
    if (e[k] > max) throw new Error(`${label}: höchstens ${max.toLocaleString('de-DE')} ${unit}`);
  }
  if (body.source !== undefined) e.source = ['manual', 'off', 'ai'].includes(body.source) ? body.source : 'manual';
  return e;
}

const publicUser = (u) => ({
  id: u.id,
  username: u.username,
  displayName: u.display_name || u.username,
  isAdmin: !!u.is_admin,
  createdAt: u.created_at,
});

const userProfile = (u) => {
  const stored = u.profile ? JSON.parse(u.profile) : null;
  return { profile: { ...DEFAULT_PROFILE, ...(stored || {}) }, configured: !!stored };
};

const profileView = (u) => {
  const { profile, configured } = userProfile(u);
  return { profile, targets: computeTargets(profile), configured };
};

const PROFILE_LIMITS = { age: [10, 120, 'Alter', 'Jahre'], heightCm: [100, 250, 'Größe', 'cm'], weightKg: [20, 400, 'Gewicht', 'kg'] };

export function createApp({ db, env = globalThis.process?.env ?? {}, fetchProducts = searchProducts, fetchProduct = getProduct, parseMeal = parseMealText, readLabel = parseLabel }) {
  const app = new Hono();

  const userCount = async () => (await db.get('SELECT COUNT(*) AS n FROM users')).n;
  const adminCount = async () => (await db.get('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1')).n;
  const signupOpen = async () => !!(await getSetting(db, 'signup_open', false));
  const freshUser = (id) => db.get('SELECT * FROM users WHERE id = ?', id);
  const aiLimitHit = async (c) => (await bump(db, `ai:${uid(c)}`, 86400)) > AI_PER_DAY;
  const AI_LIMIT_MSG = { error: 'Tageslimit für die KI erreicht. Morgen geht es weiter.' };

  const searchKey = (q) => q.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 100);

  /** Suche in Open Food Facts mit 7 Tagen Cache. Bei einem Ausfall kommen alte Treffer, ohne Cache wirft sie. */
  async function searchFoods(q) {
    const cached = await db.get('SELECT json, fetched_at > datetime(\'now\', \'-7 days\') AS fresh FROM searches WHERE q = ?', q);
    if (cached?.fresh) return JSON.parse(cached.json);
    try {
      const products = await fetchProducts(q);
      await db.run(
        "INSERT INTO searches (q, json) VALUES (?, ?) ON CONFLICT(q) DO UPDATE SET json = excluded.json, fetched_at = datetime('now')",
        q,
        JSON.stringify(products)
      );
      return products;
    } catch (err) {
      console.error(`Open Food Facts Suche "${q}":`, err.message);
      if (cached) return JSON.parse(cached.json); // lieber alte Treffer als gar keine
      throw err;
    }
  }

  /** Markenprodukte aus der KI-Antwort in Open Food Facts nachschlagen. Klappt das nicht, bleibt die Schätzung. */
  async function withProducts(result) {
    let left = 4; // je bis zu 2 Suchen, Open Food Facts erlaubt nur 10 pro Minute
    const items = await Promise.all(
      result.items.map(async (item) => {
        if (!item.brand || left-- <= 0) return item;
        const name = item.name.toLowerCase().includes(item.brand.toLowerCase()) ? item.name : `${item.brand} ${item.name}`;
        let timer;
        const timeout = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('Zeitlimit')), OFF_WAIT_MS)));
        try {
          // Mit genauer Sorte findet die Suche oft nichts ("Ehrmann Skyr Natur"), dann in den Produkten der Marke schauen
          for (const q of [name, item.brand]) {
            const match = matchProduct(item, await Promise.race([searchFoods(searchKey(q)), timeout]));
            if (match !== item) return match;
          }
          return item;
        } catch {
          return item;
        } finally {
          clearTimeout(timer);
        }
      })
    );
    return { ...result, items };
  }

  const weightUpsert = (userId, date, kg) => ({
    sql: 'INSERT INTO weights (user_id, date, kg) VALUES (?, ?, ?) ON CONFLICT(user_id, date) DO UPDATE SET kg = excluded.kg',
    params: [userId, date, kg],
  });

  // Neuestes Gewicht ins Profil übernehmen, damit das Kalorienziel mitwandert (auch nach dem Löschen)
  async function syncProfileWeight(userId) {
    const latest = await db.get('SELECT kg FROM weights WHERE user_id = ? ORDER BY date DESC LIMIT 1', userId);
    const { profile, configured } = userProfile(await freshUser(userId));
    if (configured && latest) {
      await db.run('UPDATE users SET profile = ? WHERE id = ?', JSON.stringify({ ...profile, weightKg: latest.kg }), userId);
    }
  }

  async function startSession(c, userId) {
    const token = await createSession(db, userId);
    const proto = c.req.header('x-forwarded-proto') || new URL(c.req.url).protocol.replace(':', '');
    setCookie(c, COOKIE, token, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: proto === 'https',
      path: '/',
      maxAge: 60 * 60 * 24 * SESSION_DAYS,
    });
    return token;
  }

  async function createUser({ username, password, displayName, isAdmin = false }) {
    username = String(username || '').trim();
    if (!USERNAME_RE.test(username)) {
      throw Object.assign(new Error('Benutzername: 3–32 Zeichen, nur Buchstaben, Zahlen, Punkt, Minus und Unterstrich.'), { status: 400 });
    }
    const pwError = validatePassword(password);
    if (pwError) throw Object.assign(new Error(pwError), { status: 400 });
    if (await db.get('SELECT 1 FROM users WHERE username = ?', username)) {
      throw Object.assign(new Error('Dieser Benutzername ist schon vergeben.'), { status: 409 });
    }
    const hash = await hashPassword(password);
    const first = (await userCount()) === 0;
    const row = await db.get(
      'INSERT INTO users (username, display_name, password_hash, is_admin) VALUES (?, ?, ?, ?) RETURNING *',
      username,
      String(displayName || '').trim().slice(0, 60) || null,
      hash,
      first || isAdmin ? 1 : 0
    );
    return freshUser(row.id);
  }

  app.onError((err, c) => {
    if (err instanceof AiError) return c.json({ error: err.message }, err.status);
    if (err.status && err.status < 500) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: 'Serverfehler. Bitte versuch es gleich noch mal.' }, 500); // keine internen Details nach außen
  });

  app.use('/api/*', secureHeaders());

  // Nutzer aus dem Sitzungs-Cookie lesen
  app.use('/api/*', async (c, next) => {
    c.set('token', getCookie(c, COOKIE));
    c.set('user', await userForToken(db, c.get('token')));
    return next();
  });

  // --- Sitzung & Anmeldung (ohne Login erreichbar) ---
  app.get('/api/session', async (c) => {
    const u = c.get('user');
    const [users, open] = await Promise.all([u ? 1 : userCount(), signupOpen()]);
    return c.json({
      user: u ? publicUser(u) : null,
      profile: u ? profileView(u) : null, // spart der App beim Start eine zweite Anfrage
      needsSetup: users === 0,
      signupOpen: open,
      aiEnabled: !!env.DEEPSEEK_API_KEY,
    });
  });

  app.post('/api/auth/register', async (c) => {
    if ((await userCount()) > 0 && !(await signupOpen())) {
      return c.json({ error: 'Die Registrierung ist geschlossen. Frag den Admin nach einem Konto.' }, 403);
    }
    const ip = c.req.header('cf-connecting-ip') || 'local';
    if ((await bump(db, `register:${ip}`, 3600)) > 5) return c.json({ error: 'Zu viele Registrierungen. Versuch es später noch mal.' }, 429);
    const body = await c.req.json().catch(() => ({}));
    const user = await createUser(body);
    await startSession(c, user.id);
    return c.json({ user: publicUser(user) }, 201);
  });

  app.post('/api/auth/login', async (c) => {
    const { username, password } = await c.req.json().catch(() => ({}));
    const ip = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for')?.split(',')[0].trim() || 'local';
    const key = `login:${ip}|${String(username || '').toLowerCase()}`;
    if ((await hits(db, key, 900)) >= LOGIN_MAX) return c.json({ error: 'Zu viele Fehlversuche. Warte 15 Minuten.' }, 429);
    const user = await db.get('SELECT * FROM users WHERE username = ?', String(username || '').trim());
    if (!user || !(await verifyPassword(String(password || ''), user.password_hash))) {
      await bump(db, key, 900);
      return c.json({ error: 'Benutzername oder Passwort falsch.' }, 401);
    }
    await db.run('DELETE FROM rate_limits WHERE key = ?', key);
    await startSession(c, user.id);
    return c.json({ user: publicUser(user) });
  });

  app.post('/api/auth/logout', async (c) => {
    await deleteSession(db, c.get('token'));
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });


  // Ab hier nur mit Anmeldung
  app.use('/api/*', async (c, next) => {
    if (!c.get('user')) return c.json({ error: 'Nicht angemeldet' }, 401);
    return next();
  });

  const uid = (c) => c.get('user').id;

  // --- Eigenes Konto ---
  app.put('/api/account', async (c) => {
    const { displayName } = await c.req.json().catch(() => ({}));
    await db.run('UPDATE users SET display_name = ? WHERE id = ?', String(displayName || '').trim().slice(0, 60) || null, uid(c));
    return c.json({ user: publicUser(await freshUser(uid(c))) });
  });

  app.put('/api/account/password', async (c) => {
    const { currentPassword, newPassword } = await c.req.json().catch(() => ({}));
    const user = await freshUser(uid(c));
    if (!(await verifyPassword(String(currentPassword || ''), user.password_hash))) {
      return c.json({ error: 'Das aktuelle Passwort stimmt nicht.' }, 400);
    }
    const pwError = validatePassword(newPassword);
    if (pwError) return c.json({ error: pwError }, 400);
    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(newPassword), user.id);
    await deleteOtherSessions(db, user.id, c.get('token')); // andere Geräte abmelden
    return c.json({ ok: true });
  });

  app.delete('/api/account', async (c) => {
    const { password } = await c.req.json().catch(() => ({}));
    const user = await freshUser(uid(c));
    if (!(await verifyPassword(String(password || ''), user.password_hash))) {
      return c.json({ error: 'Das Passwort stimmt nicht.' }, 400);
    }
    if (user.is_admin && (await adminCount()) === 1 && (await userCount()) > 1) {
      return c.json({ error: 'Du bist der einzige Admin. Mach zuerst jemand anderen zum Admin.' }, 400);
    }
    await db.run('DELETE FROM users WHERE id = ?', user.id); // Einträge, Gewichte, Sitzungen fallen per CASCADE weg
    deleteCookie(c, COOKIE, { path: '/' });
    return c.body(null, 204);
  });

  // --- Admin: Nutzerverwaltung ---
  const adminOnly = async (c, next) => {
    if (!c.get('user').is_admin) return c.json({ error: 'Nur für Admins' }, 403);
    return next();
  };

  app.get('/api/admin/users', adminOnly, async (c) => {
    const users = await db.all(
      `SELECT u.*, (SELECT COUNT(*) FROM entries e WHERE e.user_id = u.id) AS entry_count,
              (SELECT MAX(date) FROM entries e WHERE e.user_id = u.id) AS last_entry
       FROM users u ORDER BY u.created_at`
    );
    return c.json({
      users: users.map((u) => ({ ...publicUser(u), entryCount: u.entry_count, lastEntry: u.last_entry })),
      signupOpen: await signupOpen(),
    });
  });

  app.post('/api/admin/users', adminOnly, async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const user = await createUser({ ...body, isAdmin: !!body.isAdmin });
    return c.json({ user: publicUser(user) }, 201);
  });

  app.patch('/api/admin/users/:id', adminOnly, async (c) => {
    const id = Number(c.req.param('id'));
    const target = await freshUser(id);
    if (!target) return c.json({ error: 'Nicht gefunden' }, 404);
    const body = await c.req.json().catch(() => ({}));
    if (body.isAdmin !== undefined) {
      if (!body.isAdmin && target.is_admin && (await adminCount()) === 1) {
        return c.json({ error: 'Es muss mindestens einen Admin geben.' }, 400);
      }
      await db.run('UPDATE users SET is_admin = ? WHERE id = ?', body.isAdmin ? 1 : 0, id);
    }
    if (body.password !== undefined) {
      const pwError = validatePassword(body.password);
      if (pwError) return c.json({ error: pwError }, 400);
      await db.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(body.password), id);
      await db.run('DELETE FROM sessions WHERE user_id = ?', id);
    }
    return c.json({ user: publicUser(await freshUser(id)) });
  });

  app.delete('/api/admin/users/:id', adminOnly, async (c) => {
    const id = Number(c.req.param('id'));
    if (id === uid(c)) return c.json({ error: 'Dein eigenes Konto löschst du unter "Konto".' }, 400);
    const r = await db.run('DELETE FROM users WHERE id = ?', id);
    return r.changes ? c.body(null, 204) : c.json({ error: 'Nicht gefunden' }, 404);
  });

  app.put('/api/admin/settings', adminOnly, async (c) => {
    const body = await c.req.json().catch(() => ({}));
    if (body.signupOpen !== undefined) await setSetting(db, 'signup_open', !!body.signupOpen);
    return c.json({ signupOpen: await signupOpen() });
  });

  // --- Profil & Ziele ---
  app.get('/api/profile', (c) => c.json(profileView(c.get('user'))));

  app.put('/api/profile', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const p = userProfile(c.get('user')).profile;
    if (['male', 'female'].includes(body.sex)) p.sex = body.sex;
    for (const [k, [min, max, label, unit]] of Object.entries(PROFILE_LIMITS)) {
      if (body[k] === undefined) continue;
      const v = Number(body[k]);
      if (!(v >= min && v <= max)) return c.json({ error: `${label}: ${min} bis ${max} ${unit}` }, 400);
      p[k] = k === 'weightKg' ? r1(v) : v;
    }
    if (body.activity in ACTIVITY) p.activity = body.activity;
    if (body.goal in GOALS) p.goal = body.goal;
    if (body.kcalOverride !== undefined) {
      const v = Number(body.kcalOverride);
      if (v !== 0 && !(v >= 500 && v <= 10000)) return c.json({ error: 'Eigenes Kalorienziel: 500 bis 10.000 kcal' }, 400);
      p.kcalOverride = v || null;
    }
    if (body.macros) {
      const m = { protein: +body.macros.protein || 0, carbs: +body.macros.carbs || 0, fat: +body.macros.fat || 0 };
      if (Math.min(m.protein, m.carbs, m.fat) < 0 || Math.round(m.protein + m.carbs + m.fat) !== 100) return c.json({ error: 'Makros müssen zusammen 100 % ergeben' }, 400);
      p.macros = m;
    }
    const writes = [{ sql: 'UPDATE users SET profile = ? WHERE id = ?', params: [JSON.stringify(p), uid(c)] }];
    // Neues Gewicht auch in den Verlauf, sonst überschreibt es der nächste ältere Eintrag wieder
    if (body.weightKg !== undefined && isDate(body.date || '')) writes.push(weightUpsert(uid(c), body.date, p.weightKg));
    await db.batch(writes);
    return c.json({ profile: p, targets: computeTargets(p), configured: true });
  });

  // --- Tagebuch ---
  app.get('/api/day/:date', async (c) => {
    const date = c.req.param('date');
    if (!isDate(date)) return c.json({ error: 'Ungültiges Datum' }, 400);
    // Gleichzeitig statt nacheinander: jede Abfrage ist auf D1 ein eigener Weg übers Netz
    const [entries, streak, water] = await Promise.all([
      db.all('SELECT * FROM entries WHERE user_id = ? AND date = ? ORDER BY id', uid(c), date),
      computeStreak(db, uid(c), date),
      db.get('SELECT ml FROM water WHERE user_id = ? AND date = ?', uid(c), date),
    ]);
    return c.json({ date, entries, totals: sumEntries(entries), targets: profileView(c.get('user')).targets, streak, water: water?.ml ?? 0 });
  });

  // --- Wasser ---
  app.put('/api/water/:date', async (c) => {
    const date = c.req.param('date');
    const { ml } = await c.req.json().catch(() => ({}));
    const v = Math.round(Number(ml));
    if (!isDate(date) || !(v >= 0 && v <= 10000)) return c.json({ error: 'Ungültige Eingabe' }, 400);
    await db.run(
      'INSERT INTO water (user_id, date, ml) VALUES (?, ?, ?) ON CONFLICT(user_id, date) DO UPDATE SET ml = excluded.ml',
      uid(c),
      date,
      v
    );
    return c.json({ date, ml: v });
  });

  // --- Lieblingsmahlzeiten ---
  app.get('/api/favorites', async (c) => {
    const rows = await db.all('SELECT id, name, items FROM favorites WHERE user_id = ? ORDER BY name COLLATE NOCASE', uid(c));
    return c.json(rows.map((r) => ({ ...r, items: JSON.parse(r.items) })));
  });

  app.post('/api/favorites', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const name = String(body.name || '').trim().slice(0, 80);
    if (!name || !Array.isArray(body.items) || !body.items.length || body.items.length > 30) {
      return c.json({ error: 'Name und Einträge nötig' }, 400);
    }
    let items;
    try {
      // date/meal sind Platzhalter, damit cleanEntry dieselben Regeln wie beim Eintragen anwendet
      items = body.items.map((i) => {
        const { date, meal, ...rest } = cleanEntry({ ...i, date: '2000-01-01', meal: 'snack' });
        return rest;
      });
    } catch (err) {
      return c.json({ error: err.message }, 400);
    }
    const row = await db.get('INSERT INTO favorites (user_id, name, items) VALUES (?, ?, ?) RETURNING id, name', uid(c), name, JSON.stringify(items));
    return c.json({ ...row, items }, 201);
  });

  app.delete('/api/favorites/:id', async (c) => {
    const r = await db.run('DELETE FROM favorites WHERE id = ? AND user_id = ?', Number(c.req.param('id')), uid(c));
    return r.changes ? c.body(null, 204) : c.json({ error: 'Nicht gefunden' }, 404);
  });

  app.post('/api/entries', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const list = Array.isArray(body) ? body : [body];
    if (!list.length || list.length > MAX_BATCH) return c.json({ error: `1 bis ${MAX_BATCH} Einträge auf einmal` }, 400);
    let rows;
    try {
      rows = list.map((b) => ({ ...cleanEntry(b), user_id: uid(c) }));
    } catch (err) {
      return c.json({ error: err.message }, 400);
    }
    const created = (
      await db.batch(
        rows.map((e) => {
          const keys = Object.keys(e);
          return {
            sql: `INSERT INTO entries (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')}) RETURNING *`,
            params: keys.map((k) => e[k]),
          };
        })
      )
    ).map((r) => r[0]);
    return c.json(Array.isArray(body) ? created : created[0], 201);
  });

  app.patch('/api/entries/:id', async (c) => {
    let e;
    try {
      e = cleanEntry(await c.req.json().catch(() => ({})), true);
    } catch (err) {
      return c.json({ error: err.message }, 400);
    }
    const keys = Object.keys(e);
    if (!keys.length) return c.json({ error: 'Nichts zu ändern' }, 400);
    const row = await db.get(
      `UPDATE entries SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND user_id = ? RETURNING *`,
      ...keys.map((k) => e[k]),
      Number(c.req.param('id')),
      uid(c)
    );
    return row ? c.json(row) : c.json({ error: 'Nicht gefunden' }, 404);
  });

  app.delete('/api/entries/:id', async (c) => {
    const r = await db.run('DELETE FROM entries WHERE id = ? AND user_id = ?', Number(c.req.param('id')), uid(c));
    return r.changes ? c.body(null, 204) : c.json({ error: 'Nicht gefunden' }, 404);
  });

  // Zuletzt gegessene Lebensmittel (für Schnellauswahl). Mit ?meal= kommt zuerst, was es zu dieser Mahlzeit in den letzten 30 Tagen gab.
  app.get('/api/recent', async (c) => {
    const rows = await db.all(
      `SELECT name, brand, barcode, amount_g, kcal, protein, carbs, fat,
              kcal_100, protein_100, carbs_100, fat_100, source, MAX(id) AS last_id, COUNT(*) AS times
       FROM entries WHERE user_id = ? GROUP BY lower(name), coalesce(brand, '')
       ORDER BY SUM(meal = ? AND date >= date('now', '-30 days')) > 0 DESC, last_id DESC LIMIT 150`,
      uid(c),
      c.req.query('meal') || ''
    );
    return c.json(rows);
  });

  // Verlauf der letzten Tage
  app.get('/api/history', async (c) => {
    const days = Math.min(Number(c.req.query('days')) || 30, 365);
    const rows = await db.all(
      `SELECT date, ROUND(SUM(kcal)) AS kcal, ROUND(SUM(protein),1) AS protein, ROUND(SUM(carbs),1) AS carbs, ROUND(SUM(fat),1) AS fat
       FROM entries WHERE user_id = ? AND date >= date('now', ?) GROUP BY date ORDER BY date`,
      uid(c),
      `-${days} days`
    );
    return c.json(rows);
  });

  // --- Erinnerungen (Web Push) ---
  app.get('/api/push', async (c) => c.json({ publicKey: (await getVapid(db)).publicKey, hour: REMINDER_HOUR }));

  app.post('/api/push', async (c) => {
    const { endpoint, tz } = await c.req.json().catch(() => ({}));
    if (!validEndpoint(endpoint)) return c.json({ error: 'Unbekannter Push-Dienst' }, 400);
    await db.run(
      'INSERT INTO push_subs (endpoint, user_id, tz) VALUES (?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, tz = excluded.tz',
      endpoint,
      uid(c),
      validTimeZone(tz) ? tz : 'Europe/Berlin'
    );
    await setSetting(db, 'app_origin', new URL(c.req.url).origin); // VAPID "sub" für den Cron, der keine Anfrage hat
    return c.json({ ok: true }, 201);
  });

  app.delete('/api/push', async (c) => {
    const { endpoint } = await c.req.json().catch(() => ({}));
    await db.run('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?', String(endpoint || ''), uid(c));
    return c.body(null, 204);
  });

  // --- Freunde & Wochen-Challenge ---
  // Freunde sehen nur Namen und Zählwerte der Challenge, nie einzelne Einträge.
  const friendView = (u) => ({ id: u.id, username: u.username, displayName: u.display_name || u.username });

  app.get('/api/friends', async (c) => {
    const me = uid(c);
    const rows = await db.all(
      `SELECT f.user_id, f.friend_id, f.accepted, u.id, u.username, u.display_name
       FROM friends f JOIN users u ON u.id = CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END
       WHERE f.user_id = ? OR f.friend_id = ? ORDER BY u.username COLLATE NOCASE`,
      me,
      me,
      me
    );
    return c.json({
      friends: rows.filter((r) => r.accepted).map(friendView),
      incoming: rows.filter((r) => !r.accepted && r.friend_id === me).map(friendView),
      outgoing: rows.filter((r) => !r.accepted && r.user_id === me).map(friendView),
    });
  });

  app.post('/api/friends', async (c) => {
    const { username } = await c.req.json().catch(() => ({}));
    const other = await db.get('SELECT * FROM users WHERE username = ?', String(username || '').trim().replace(/^@/, ''));
    if (!other) return c.json({ error: 'Diesen Benutzernamen gibt es nicht.' }, 404);
    if (other.id === uid(c)) return c.json({ error: 'Mit dir selbst bist du schon befreundet. 🙂' }, 400);
    // Hat der andere schon angefragt, gilt das als Annahme
    const reverse = await db.run('UPDATE friends SET accepted = 1 WHERE user_id = ? AND friend_id = ?', other.id, uid(c));
    if (!reverse.changes) {
      await db.run('INSERT INTO friends (user_id, friend_id) VALUES (?, ?) ON CONFLICT DO NOTHING', uid(c), other.id);
    }
    const { accepted } = await db.get('SELECT MAX(accepted) AS accepted FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)', uid(c), other.id, other.id, uid(c));
    return c.json({ friend: friendView(other), accepted: !!accepted }, 201);
  });

  app.post('/api/friends/:id/accept', async (c) => {
    const r = await db.run('UPDATE friends SET accepted = 1 WHERE user_id = ? AND friend_id = ?', Number(c.req.param('id')), uid(c));
    return r.changes ? c.json({ ok: true }) : c.json({ error: 'Keine offene Anfrage' }, 404);
  });

  app.delete('/api/friends/:id', async (c) => {
    const other = Number(c.req.param('id'));
    await db.run(
      'DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)',
      uid(c),
      other,
      other,
      uid(c)
    );
    return c.body(null, 204);
  });

  // Rangliste der letzten 7 Tage für dich und deine Freunde
  app.get('/api/friends/leaderboard', async (c) => {
    const me = uid(c);
    const today = isDate(c.req.query('today') || '') ? c.req.query('today') : new Date().toISOString().slice(0, 10);
    const from = shiftDate(today, -6);
    const users = await db.all(
      `SELECT * FROM users WHERE id = ? OR id IN (
         SELECT friend_id FROM friends WHERE user_id = ? AND accepted = 1
         UNION SELECT user_id FROM friends WHERE friend_id = ? AND accepted = 1)`,
      me,
      me,
      me
    );
    const ids = users.map((u) => u.id);
    const days = await db.all(
      `SELECT user_id, date, SUM(kcal) AS kcal, SUM(protein) AS protein FROM entries
       WHERE user_id IN (${ids.map(() => '?').join(',')}) AND date BETWEEN ? AND ? GROUP BY user_id, date`,
      ...ids,
      from,
      today
    );
    const board = users.map((u) => {
      const t = computeTargets(userProfile(u).profile);
      const mine = days.filter((d) => d.user_id === u.id);
      const logged = mine.length;
      const protein = mine.filter((d) => d.protein >= t.protein * 0.9).length;
      const onTarget = mine.filter((d) => Math.abs(d.kcal - t.kcal) <= t.kcal * 0.1).length;
      return { ...friendView(u), me: u.id === me, logged, protein, onTarget, points: logged + protein + onTarget };
    });
    board.sort((a, b) => b.points - a.points || b.protein - a.protein);
    return c.json({ from, to: today, board });
  });

  // --- Lebensmittel (Open Food Facts) ---
  app.get('/api/foods/search', async (c) => {
    const q = searchKey(c.req.query('q') || '');
    if (q.length < 3) return c.json([]);
    try {
      return c.json(await searchFoods(q));
    } catch {
      return c.json({ error: 'Die Lebensmittel-Datenbank antwortet gerade nicht. Versuch es gleich noch mal oder nimm die KI-Eingabe.' }, 502);
    }
  });

  app.get('/api/foods/barcode/:code', async (c) => {
    const code = c.req.param('code');
    if (!BARCODE_RE.test(code)) return c.json({ error: 'Ungültiger Barcode' }, 400);
    try {
      const product = await fetchProduct(db, code);
      return product ? c.json(product) : c.json({ error: 'Produkt nicht gefunden' }, 404);
    } catch (err) {
      console.error(`Open Food Facts Barcode ${code}:`, err.message);
      return c.json({ error: 'Die Lebensmittel-Datenbank antwortet gerade nicht. Versuch es gleich noch mal.' }, 502);
    }
  });

  // Unbekanntes Produkt: Nährwerttabelle abfotografieren, die KI liest sie ab, gespeichert unter dem Barcode
  app.post('/api/foods/barcode/:code/label', async (c) => {
    const code = c.req.param('code');
    if (!BARCODE_RE.test(code)) return c.json({ error: 'Ungültiger Barcode' }, 400);
    const { image, name = '' } = await c.req.json().catch(() => ({}));
    checkImage(image);
    if (await aiLimitHit(c)) return c.json(AI_LIMIT_MSG, 429);
    const product = await readLabel(image, code, String(name), env);
    if (!product) return c.json({ error: 'Ich konnte die Nährwerttabelle nicht lesen. Probier ein schärferes Foto, möglichst gerade von vorn.' }, 422);
    await saveProduct(db, product);
    return c.json(product);
  });

  // --- KI (DeepSeek) ---
  app.post('/api/ai/parse', async (c) => {
    const { text } = await c.req.json().catch(() => ({}));
    if (!text || !String(text).trim()) return c.json({ error: 'Text fehlt' }, 400);
    if (await aiLimitHit(c)) return c.json(AI_LIMIT_MSG, 429);
    return c.json(await withProducts(await parseMeal(String(text), env)));
  });

  app.post('/api/ai/photo', async (c) => {
    const { image, text = '' } = await c.req.json().catch(() => ({}));
    checkImage(image);
    if (await aiLimitHit(c)) return c.json(AI_LIMIT_MSG, 429);
    return c.json(await withProducts(await parseMeal(String(text), env, image)));
  });

  // --- Gewicht ---
  app.get('/api/weights', async (c) => c.json(await db.all('SELECT date, kg FROM weights WHERE user_id = ? ORDER BY date', uid(c))));

  app.post('/api/weights', async (c) => {
    const { date, kg } = await c.req.json().catch(() => ({}));
    if (!isDate(date || '')) return c.json({ error: 'Ungültiges Datum' }, 400);
    if (!(Number(kg) >= 20 && Number(kg) <= 400)) return c.json({ error: 'Gewicht: 20 bis 400 kg' }, 400);
    await db.batch([weightUpsert(uid(c), date, r1(kg))]);
    await syncProfileWeight(uid(c));
    return c.json({ date, kg: r1(kg) }, 201);
  });

  app.delete('/api/weights/:date', async (c) => {
    await db.run('DELETE FROM weights WHERE user_id = ? AND date = ?', uid(c), c.req.param('date'));
    await syncProfileWeight(uid(c));
    return c.body(null, 204);
  });

  // --- Export ---
  app.get('/api/export', async (c) => {
    const user = await freshUser(uid(c));
    c.header('Content-Disposition', `attachment; filename="bissen-${user.username}-${new Date().toISOString().slice(0, 10)}.json"`);
    return c.json({
      exportedAt: new Date().toISOString(),
      account: publicUser(user),
      profile: userProfile(user).profile,
      entries: await db.all('SELECT * FROM entries WHERE user_id = ? ORDER BY date, id', user.id),
      weights: await db.all('SELECT date, kg FROM weights WHERE user_id = ? ORDER BY date', user.id),
      workoutSets: await db.all('SELECT date, exercise, reps, kg FROM workout_sets WHERE user_id = ? ORDER BY date, id', user.id),
      activities: await db.all('SELECT date, type, minutes, kcal FROM activities WHERE user_id = ? ORDER BY date, id', user.id),
      water: await db.all('SELECT date, ml FROM water WHERE user_id = ? ORDER BY date', user.id),
      favorites: await db.all('SELECT name, items FROM favorites WHERE user_id = ? ORDER BY id', user.id),
      health: await db.all('SELECT date, steps, active_kcal FROM health WHERE user_id = ? ORDER BY date', user.id),
    });
  });

  // CSV für Excel & Co.: Semikolon und Dezimalkomma, wie deutsche Tabellenprogramme es erwarten
  app.get('/api/export.csv', async (c) => {
    const user = await freshUser(uid(c));
    const rows = await db.all(
      'SELECT date, meal, name, brand, amount_g, kcal, protein, carbs, fat, source FROM entries WHERE user_id = ? ORDER BY date, id',
      user.id
    );
    const cell = (v) => {
      if (v === null || v === undefined) return '';
      if (typeof v === 'number') return String(v).replace('.', ',');
      let t = String(v);
      if (/^[=+\-@]/.test(t)) t = `'${t}`; // keine Formeln in Excel einschleusen
      return /[;"'\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const head = ['Datum', 'Mahlzeit', 'Name', 'Marke', 'Menge (g)', 'kcal', 'Eiweiß (g)', 'Kohlenhydrate (g)', 'Fett (g)', 'Quelle'];
    const lines = [head.join(';'), ...rows.map((r) => Object.values(r).map(cell).join(';'))];
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="bissen-${user.username}-${new Date().toISOString().slice(0, 10)}.csv"`);
    return c.body('\ufeff' + lines.join('\r\n') + '\r\n'); // BOM, damit Excel Umlaute erkennt
  });


  return app;
}

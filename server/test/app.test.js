import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { dumpSql, weeklyJob } from '../src/backup.js';
import { createApp } from '../src/app.js';
import { computeTargets } from '../src/nutrition.js';
import { normalizeProduct, getProduct, matchProduct } from '../src/off.js';
import { parseMealText, sanitizeItems, sanitizeLabel } from '../src/ai.js';
import { validGtin } from '../../web/src/gtin.js';
import { numText, once, rescale, thousandsText } from '../../web/src/util.js';

function client(app) {
  let cookie = '';
  const req = async (path, opts = {}) => {
    const res = await app.request(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...(opts.headers || {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    return res;
  };
  return req;
}

let searchCalls = 0;

function base(env = {}) {
  const db = openDb(':memory:');
  const app = createApp({
    db,
    env,
    fetchProducts: async (q) => {
      searchCalls++;
      if (q === 'kaputt') throw new Error('OFF 503');
      return [{ name: `Treffer ${q}`, kcal_100: 100 }];
    },
    fetchProduct: async (_db, code) => (code === '4000000000000' ? { name: 'Testprodukt', kcal_100: 250 } : null),
    readLabel: async (_img, code, name) => (code === '4000000000017' ? { barcode: code, name: name || 'Etikett', kcal_100: 120, source: 'label' } : null),
    parseMeal: async (text) => ({ items: [{ name: text, kcal: 100, protein: 1, carbs: 2, fat: 3 }], meal: null }),
  });
  return { db, app };
}

/** App mit angemeldetem erstem Nutzer (Admin) */
function setup(env = {}) {
  const { db, app } = base(env);
  const req = client(app);
  const ready = req('/api/auth/register', { method: 'POST', body: { username: 'lukas', password: 'geheim123' } });
  const wrapped = async (...a) => {
    await ready;
    return req(...a);
  };
  return { db, app, req: wrapped };
}

test('Kalorienziel nach Mifflin-St Jeor', () => {
  const t = computeTargets({ sex: 'male', age: 30, heightCm: 180, weightKg: 80, activity: 'sedentary', goal: 'maintain' });
  assert.equal(t.bmr, 1780);
  assert.equal(t.kcal, 2136);
  assert.equal(t.protein, Math.round((2136 * 0.3) / 4));
});

test('Kalorienziel fällt nicht unter Minimum', () => {
  const t = computeTargets({ sex: 'female', age: 70, heightCm: 150, weightKg: 45, activity: 'sedentary', goal: 'lose_fast' });
  assert.equal(t.kcal, 1200);
});

test('Einträge anlegen, Tagessumme, ändern, löschen', async () => {
  const { req } = setup();
  let r = await req('/api/entries', {
    method: 'POST',
    body: [
      { date: '2026-12-10', meal: 'breakfast', name: 'Haferflocken', kcal: 370, protein: 13.5, carbs: 59, fat: 7 },
      { date: '2026-12-10', meal: 'lunch', name: 'Apfel', kcal: 80, protein: 0.4, carbs: 19, fat: 0.2 },
    ],
  });
  assert.equal(r.status, 201);
  const [oats] = await r.json();

  r = await req('/api/day/2026-12-10');
  let day = await r.json();
  assert.equal(day.entries.length, 2);
  assert.deepEqual(day.totals, { kcal: 450, protein: 13.9, carbs: 78, fat: 7.2 });

  r = await req(`/api/entries/${oats.id}`, { method: 'PATCH', body: { kcal: 185, amount_g: 50 } });
  assert.equal((await r.json()).kcal, 185);

  r = await req(`/api/entries/${oats.id}`, { method: 'DELETE' });
  assert.equal(r.status, 204);
  day = await (await req('/api/day/2026-12-10')).json();
  assert.equal(day.totals.kcal, 80);
});

test('ungültige Einträge werden abgelehnt', async () => {
  const { req } = setup();
  const r = await req('/api/entries', { method: 'POST', body: { date: 'gestern', meal: 'lunch', name: 'x', kcal: 1 } });
  assert.equal(r.status, 400);
  const r2 = await req('/api/entries', { method: 'POST', body: { date: '2026-12-10', meal: 'lunch', name: 'x', kcal: -5 } });
  assert.equal(r2.status, 400);
  const r3 = await req('/api/entries', { method: 'POST', body: undefined, headers: {} });
  assert.equal(r3.status, 400); // kaputtes/fehlendes JSON ist ein Eingabefehler, kein Serverfehler
});

test('Profil speichern und Makro-Validierung', async () => {
  const { req } = setup();
  let r = await req('/api/profile', { method: 'PUT', body: { sex: 'female', age: 28, macros: { protein: 30, carbs: 30, fat: 30 } } });
  assert.equal(r.status, 400);
  r = await req('/api/profile', { method: 'PUT', body: { sex: 'female', age: 28, kcalOverride: 1800 } });
  const body = await r.json();
  assert.equal(body.profile.sex, 'female');
  assert.equal(body.targets.kcal, 1800);
});

test('Gewicht aktualisiert das Profilgewicht', async () => {
  const { req } = setup();
  await req('/api/profile', { method: 'PUT', body: { weightKg: 90 } });
  await req('/api/weights', { method: 'POST', body: { date: '2026-12-10', kg: 88.4 } });
  const { profile } = await (await req('/api/profile')).json();
  assert.equal(profile.weightKg, 88.4);
  // Neuestes Gewicht gelöscht: das davor gilt wieder
  await req('/api/weights', { method: 'POST', body: { date: '2026-12-11', kg: 95 } });
  await req('/api/weights/2026-12-11', { method: 'DELETE' });
  assert.equal((await (await req('/api/profile')).json()).profile.weightKg, 88.4);
});

test('Barcode und Suche', async () => {
  const { req } = setup();
  assert.equal((await req('/api/foods/barcode/4000000000000')).status, 200);
  assert.equal((await req('/api/foods/barcode/4000000000001')).status, 404);
  assert.equal((await req('/api/foods/barcode/abc')).status, 400);
  const res = await (await req('/api/foods/search?q=milch')).json();
  assert.equal(res[0].name, 'Treffer milch');
});

test('Suche: ab 3 Buchstaben, Ergebnisse zwischengespeichert, Fehler als 502', async () => {
  const { req } = setup();
  searchCalls = 0;
  assert.deepEqual(await (await req('/api/foods/search?q=mi')).json(), []);
  await req('/api/foods/search?q=Käse');
  await req('/api/foods/search?q=%20k%C3%A4se%20');
  assert.equal(searchCalls, 1);
  assert.equal((await req('/api/foods/search?q=kaputt')).status, 502);
});

test('Nährwerttabelle per Foto für unbekannten Barcode', async () => {
  const { req } = setup({ DEEPSEEK_API_KEY: 'x' });
  const image = 'data:image/jpeg;base64,AAAA';
  const ok = await req('/api/foods/barcode/4000000000017/label', { method: 'POST', body: { image, name: 'Pudding' } });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).name, 'Pudding');
  assert.equal((await req('/api/foods/barcode/4000000000024/label', { method: 'POST', body: { image } })).status, 422);
  assert.equal((await req('/api/foods/barcode/4000000000017/label', { method: 'POST', body: { image: 'kein bild' } })).status, 400);
});

test('Abfotografierte Tabelle läuft im Cache nicht ab', async () => {
  const db = openDb(':memory:');
  const label = { barcode: '4000000000017', name: 'Pudding', kcal_100: 120, source: 'label' };
  await db.run("INSERT INTO foods (barcode, json, fetched_at) VALUES (?, ?, '2020-01-01')", label.barcode, JSON.stringify(label));
  assert.equal((await getProduct(db, label.barcode)).name, 'Pudding'); // kein Netzaufruf nötig
});

test('Prüfziffer und Etikett-Werte', () => {
  assert.equal(validGtin('4006381333931'), true);
  assert.equal(validGtin('4006381333932'), false);
  assert.equal(validGtin('96385074'), true);
  assert.equal(validGtin('123456'), false);
  assert.equal(sanitizeLabel({ kcal_100: null }, '1'), null);
  assert.equal(sanitizeLabel({ kcal_100: 5000 }, '1'), null);
  const p = sanitizeLabel({ kcal_100: 75.4, protein_100: 10, carbs_100: 999, name: 'Pudding' }, '4000000000017');
  assert.deepEqual([p.kcal_100, p.protein_100, p.carbs_100, p.name, p.source], [75, 10, 0, 'Pudding', 'label']);
});

test('Ohne Anmeldung kein Zugriff', async () => {
  const { app } = base();
  const req = client(app);
  assert.equal((await req('/api/profile')).status, 401);
  const s = await (await req('/api/session')).json();
  assert.equal(s.user, null);
  assert.equal(s.needsSetup, true);
});

test('Erster Nutzer wird Admin, Registrierung danach geschlossen', async () => {
  const { app } = base();
  const a = client(app);
  let r = await a('/api/auth/register', { method: 'POST', body: { username: 'lukas', password: 'geheim123', displayName: 'Lukas' } });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).user.isAdmin, true);
  const b = client(app);
  r = await b('/api/auth/register', { method: 'POST', body: { username: 'anna', password: 'geheim123' } });
  assert.equal(r.status, 403);
  await a('/api/admin/settings', { method: 'PUT', body: { signupOpen: true } });
  r = await b('/api/auth/register', { method: 'POST', body: { username: 'anna', password: 'geheim123' } });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).user.isAdmin, false);
  r = await b('/api/auth/register', { method: 'POST', body: { username: 'ANNA', password: 'geheim123' } });
  assert.equal(r.status, 409);
});

test('Validierung bei Registrierung', async () => {
  const { app } = base();
  const a = client(app);
  assert.equal((await a('/api/auth/register', { method: 'POST', body: { username: 'x', password: 'geheim123' } })).status, 400);
  assert.equal((await a('/api/auth/register', { method: 'POST', body: { username: 'lukas', password: 'kurz' } })).status, 400);
});

test('Login, Logout und Sperre nach Fehlversuchen', async () => {
  const { app } = base();
  const a = client(app);
  await a('/api/auth/register', { method: 'POST', body: { username: 'lukas', password: 'geheim123' } });
  await a('/api/auth/logout', { method: 'POST' });
  assert.equal((await a('/api/profile')).status, 401);
  assert.equal((await a('/api/auth/login', { method: 'POST', body: { username: 'lukas', password: 'falsch!!' } })).status, 401);
  assert.equal((await a('/api/auth/login', { method: 'POST', body: { username: 'Lukas', password: 'geheim123' } })).status, 200);
  assert.equal((await a('/api/profile')).status, 200);
  for (let i = 0; i < 10; i++) await a('/api/auth/login', { method: 'POST', body: { username: 'lukas', password: 'falsch!!' } });
  assert.equal((await a('/api/auth/login', { method: 'POST', body: { username: 'lukas', password: 'geheim123' } })).status, 429);
});

test('Daten sind pro Nutzer getrennt', async () => {
  const { app } = base();
  const a = client(app);
  await a('/api/auth/register', { method: 'POST', body: { username: 'lukas', password: 'geheim123' } });
  await a('/api/admin/users', { method: 'POST', body: { username: 'anna', password: 'geheim123' } });
  const e = await (await a('/api/entries', { method: 'POST', body: { date: '2026-12-10', meal: 'lunch', name: 'Pizza', kcal: 800 } })).json();
  await a('/api/weights', { method: 'POST', body: { date: '2026-12-10', kg: 80 } });
  const b = client(app);
  await b('/api/auth/login', { method: 'POST', body: { username: 'anna', password: 'geheim123' } });
  const day = await (await b('/api/day/2026-12-10')).json();
  assert.equal(day.entries.length, 0);
  assert.deepEqual(await (await b('/api/weights')).json(), []);
  assert.equal((await b(`/api/entries/${e.id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await b(`/api/entries/${e.id}`, { method: 'PATCH', body: { kcal: 1 } })).status, 404);
  assert.equal((await b('/api/admin/users')).status, 403);
  assert.equal((await (await a('/api/day/2026-12-10')).json()).entries.length, 1);
});

test('Passwort ändern meldet andere Geräte ab', async () => {
  const { app } = base();
  const a = client(app);
  await a('/api/auth/register', { method: 'POST', body: { username: 'lukas', password: 'geheim123' } });
  const b = client(app);
  await b('/api/auth/login', { method: 'POST', body: { username: 'lukas', password: 'geheim123' } });
  assert.equal((await a('/api/account/password', { method: 'PUT', body: { currentPassword: 'falsch', newPassword: 'neuesPW123' } })).status, 400);
  assert.equal((await a('/api/account/password', { method: 'PUT', body: { currentPassword: 'geheim123', newPassword: 'neuesPW123' } })).status, 200);
  assert.equal((await a('/api/profile')).status, 200);
  assert.equal((await b('/api/profile')).status, 401);
});

test('Konto löschen entfernt alle Daten', async () => {
  const { app, db } = base();
  const a = client(app);
  await a('/api/auth/register', { method: 'POST', body: { username: 'lukas', password: 'geheim123' } });
  await a('/api/entries', { method: 'POST', body: { date: '2026-12-10', meal: 'lunch', name: 'Pizza', kcal: 800 } });
  assert.equal((await a('/api/account', { method: 'DELETE', body: { password: 'falsch' } })).status, 400);
  assert.equal((await a('/api/account', { method: 'DELETE', body: { password: 'geheim123' } })).status, 204);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM entries').get().n, 0);
  assert.equal((await a('/api/profile')).status, 401);
});

test('Letzter Admin bleibt erhalten', async () => {
  const { app } = base();
  const a = client(app);
  const me = (await (await a('/api/auth/register', { method: 'POST', body: { username: 'lukas', password: 'geheim123' } })).json()).user;
  await a('/api/admin/users', { method: 'POST', body: { username: 'anna', password: 'geheim123' } });
  assert.equal((await a(`/api/admin/users/${me.id}`, { method: 'PATCH', body: { isAdmin: false } })).status, 400);
  assert.equal((await a('/api/account', { method: 'DELETE', body: { password: 'geheim123' } })).status, 400);
  assert.equal((await a(`/api/admin/users/${me.id}`, { method: 'DELETE' })).status, 400);
});

test('KI-Endpunkt', async () => {
  const { req } = setup();
  const r = await req('/api/ai/parse', { method: 'POST', body: { text: 'Banane' } });
  assert.equal((await r.json()).items[0].name, 'Banane');
});

test('Open-Food-Facts-Produkt normalisieren', () => {
  const p = normalizeProduct({
    code: '123',
    product_name: 'Milk',
    product_name_de: 'Vollmilch',
    brands: 'Weide, Foo',
    nutriments: { energy_100g: 272, proteins_100g: 3.4, carbohydrates_100g: 4.8, fat_100g: 3.5 },
  });
  assert.equal(p.name, 'Vollmilch');
  assert.equal(p.brand, 'Weide');
  assert.equal(p.kcal_100, 65);
  assert.equal(normalizeProduct({ product_name: 'ohne Werte', nutriments: {} }), null);
});

test('KI-Antwort wird bereinigt', () => {
  const items = sanitizeItems({ items: [{ name: ' Brot ', kcal: '120.6', protein: -3, confidence: 'sure' }, { kcal: 5 }] });
  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'Brot');
  assert.equal(items[0].kcal, 121);
  assert.equal(items[0].protein, 0);
  assert.equal(items[0].confidence, 'medium');
});

test('Serie (Tage in Folge)', async () => {
  const { req } = setup();
  const add = (date) => req('/api/entries', { method: 'POST', body: { date, meal: 'snack', name: 'Apfel', kcal: 50 } });
  for (const d of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-05']) await add(d);
  // heute (10.) noch leer: Serie zählt bis gestern
  assert.equal((await (await req('/api/day/2026-12-10')).json()).streak, 3);
  await add('2026-12-10');
  assert.equal((await (await req('/api/day/2026-12-10')).json()).streak, 4);
  assert.equal((await (await req('/api/day/2026-12-12')).json()).streak, 0);
});

test('Wasser speichern und im Tag sehen', async () => {
  const { req } = setup();
  assert.equal((await req('/api/water/2026-01-05', { method: 'PUT', body: { ml: 750 } })).status, 200);
  assert.equal((await req('/api/water/2026-01-05', { method: 'PUT', body: { ml: -1 } })).status, 400);
  const day = await (await req('/api/day/2026-01-05')).json();
  assert.equal(day.water, 750);
  assert.ok(day.targets.water > 0);
});

test('Lieblingsmahlzeit anlegen, listen, löschen', async () => {
  const { req } = setup();
  const res = await req('/api/favorites', {
    method: 'POST',
    body: { name: 'Mein Frühstück', items: [{ name: 'Haferflocken', amount_g: 60, kcal: 220, protein: 8, carbs: 35, fat: 4, date: 'x' }] },
  });
  assert.equal(res.status, 201);
  const fav = await res.json();
  assert.equal(fav.items[0].date, undefined);
  const list = await (await req('/api/favorites')).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].items[0].kcal, 220);
  assert.equal((await req('/api/favorites', { method: 'POST', body: { name: 'leer', items: [] } })).status, 400);
  assert.equal((await req(`/api/favorites/${fav.id}`, { method: 'DELETE' })).status, 204);
});

test('CSV-Export mit Semikolon, Dezimalkomma und ohne Formeln', async () => {
  const { req } = setup();
  await req('/api/entries', {
    method: 'POST',
    body: [
      { date: '2026-01-05', meal: 'lunch', name: 'Nudeln; mit "Soße"', kcal: 500, protein: 12.5 },
      { date: '2026-01-05', meal: 'snack', name: '=HYPERLINK(1)', kcal: 1 },
    ],
  });
  const res = await req('/api/export.csv');
  assert.match(res.headers.get('content-type'), /text\/csv/);
  const lines = (await res.text()).replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[1], '2026-01-05;lunch;"Nudeln; mit ""Soße""";;;500;12,5;0;0;manual');
  assert.match(lines[2], /;"'=HYPERLINK\(1\)";/);
});

test('Foto-Schätzung prüft das Bild und reicht es an die KI weiter', async () => {
  const { db } = base();
  let seen = null;
  const app = createApp({ db, env: {}, parseMeal: async (text, _env, image) => ((seen = image), { items: [], meal: null }) });
  const req = client(app);
  await req('/api/auth/register', { method: 'POST', body: { username: 'lukas', password: 'geheim123' } });
  assert.equal((await req('/api/ai/photo', { method: 'POST', body: { image: 'https://evil.example/x.jpg' } })).status, 400);
  const img = 'data:image/jpeg;base64,/9j/4AAQ';
  assert.equal((await req('/api/ai/photo', { method: 'POST', body: { image: img, text: 'Pizza' } })).status, 200);
  assert.equal(seen, img);
});

test('Freunde: Anfrage, Annahme, Rangliste ohne fremde Einträge', async () => {
  const { app, req } = setup();
  await req('/api/admin/settings', { method: 'PUT', body: { signupOpen: true } });
  const anna = client(app);
  await anna('/api/auth/register', { method: 'POST', body: { username: 'anna', password: 'geheim123' } });
  await anna('/api/entries', { method: 'POST', body: { date: '2026-12-12', meal: 'lunch', name: 'Geheimes Essen', kcal: 500, protein: 200 } });

  assert.equal((await req('/api/friends', { method: 'POST', body: { username: 'gibtsnicht' } })).status, 404);
  assert.equal((await req('/api/friends', { method: 'POST', body: { username: 'lukas' } })).status, 400);
  assert.equal((await req('/api/friends', { method: 'POST', body: { username: '@anna' } })).status, 201);

  // Vor der Annahme taucht Anna nicht in der Rangliste auf
  let lb = await (await req('/api/friends/leaderboard?today=2026-12-13')).json();
  assert.equal(lb.board.length, 1);

  const incoming = (await (await anna('/api/friends')).json()).incoming;
  assert.equal(incoming[0].username, 'lukas');
  assert.equal((await anna(`/api/friends/${incoming[0].id}/accept`, { method: 'POST' })).status, 200);

  lb = await (await req('/api/friends/leaderboard?today=2026-12-13')).json();
  assert.equal(lb.board.length, 2);
  const a = lb.board.find((b) => b.username === 'anna');
  assert.equal(a.logged, 1);
  assert.equal(a.protein, 1);
  assert.ok(!JSON.stringify(lb).includes('Geheimes'));

  assert.equal((await req(`/api/friends/${a.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await (await anna('/api/friends')).json()).friends.length, 0);
});

test('Push-Abo nur für bekannte Dienste', async () => {
  const { req, db } = setup();
  assert.ok((await (await req('/api/push')).json()).publicKey);
  assert.equal((await req('/api/push', { method: 'POST', body: { endpoint: 'https://evil.example/x' } })).status, 400);
  assert.equal((await req('/api/push', { method: 'POST', body: { endpoint: 'https://fcm.googleapis.com/fcm/send/x', tz: 'Mars/Base' } })).status, 201);
  assert.equal((await db.get('SELECT tz FROM push_subs')).tz, 'Europe/Berlin');
});

test('Alte Trainingsdaten zählen nicht mehr, bleiben aber im Export', async () => {
  const { db, req } = setup();
  await req('/api/entries', { method: 'POST', body: { date: '2026-12-01', meal: 'lunch', name: 'Nudeln', kcal: 500 } });
  await db.run("INSERT INTO activities (user_id, date, type, minutes, kcal) VALUES (1, '2026-12-01', 'running', 30, 300)");
  assert.equal((await (await req('/api/day/2026-12-01')).json()).burned, undefined);
  assert.equal((await (await req('/api/export')).json()).activities.length, 1);
});

test('Backup lässt sich in eine leere Datenbank einspielen', async () => {
  const { db, req } = setup();
  await req('/api/entries', { method: 'POST', body: { date: '2026-12-01', meal: 'lunch', name: "Bauer's Brot", kcal: 250 } });
  await req('/api/weights', { method: 'POST', body: { date: '2026-12-01', kg: 80 } });
  const stored = {};
  await weeklyJob(db, { put: async (k, v) => (stored[k] = v) });
  const sql = Object.values(stored)[0];
  const body = (s) => s.slice(s.indexOf('\n')); // Kopfzeile trägt einen Zeitstempel
  assert.equal(body(sql), body(await dumpSql(db)));

  const fresh = openDb(':memory:');
  fresh.raw.exec(sql);
  assert.equal((await fresh.get('SELECT name FROM entries')).name, "Bauer's Brot");
  assert.equal((await fresh.get('SELECT kg FROM weights')).kg, 80);
  assert.equal((await fresh.get('SELECT username FROM users')).username, 'lukas');
  assert.equal((await fresh.get('SELECT COUNT(*) AS n FROM workout_sets')).n, 0);
});

test('KI-Tageslimit und Begrenzung großer Eintragslisten', async () => {
  const { db, req } = setup();
  await req('/api/session');
  await db.run("INSERT INTO rate_limits (key, first, count) VALUES ('ai:1', unixepoch(), 200)");
  assert.equal((await req('/api/ai/parse', { method: 'POST', body: { text: 'Apfel' } })).status, 429);
  const many = Array.from({ length: 101 }, () => ({ date: '2026-12-01', meal: 'lunch', name: 'x', kcal: 1 }));
  assert.equal((await req('/api/entries', { method: 'POST', body: many })).status, 400);
});

test('Sitzung liefert Profil und Ziele gleich mit', async () => {
  const { app, req } = setup();
  await req('/api/profile', { method: 'PUT', body: { weightKg: 90 } });
  const s = await (await req('/api/session')).json();
  assert.deepEqual(s.profile, await (await req('/api/profile')).json());
  assert.equal((await (await client(app)('/api/session')).json()).profile, null);
});

test('Profil lehnt unmögliche Werte ab', async () => {
  const { req } = setup();
  for (const body of [{ age: 0 }, { heightCm: 18 }, { weightKg: 'abc' }, { kcalOverride: 5 }, { kcalOverride: -100 }, { macros: { protein: 150, carbs: -50, fat: 0 } }]) {
    assert.equal((await req('/api/profile', { method: 'PUT', body })).status, 400);
  }
});

test('Zuletzt gegessen: Passendes zur Mahlzeit zuerst', async () => {
  const { req } = setup();
  const today = new Date().toISOString().slice(0, 10);
  const e = (meal, name) => ({ date: today, meal, name, kcal: 100 });
  await req('/api/entries', { method: 'POST', body: [e('breakfast', 'Müsli'), e('lunch', 'Nudeln'), e('dinner', 'Brot')] });
  const names = async (q) => (await (await req(`/api/recent${q}`)).json()).map((r) => r.name);
  assert.deepEqual(await names('?meal=breakfast'), ['Müsli', 'Brot', 'Nudeln']);
  assert.deepEqual(await names(''), ['Brot', 'Nudeln', 'Müsli']);
});

test('KI-Fehler geben keine Details des Anbieters weiter', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('Your api key: ****abcd is invalid', { status: 401 }));
  t.mock.method(console, 'error', () => {});
  await assert.rejects(parseMealText('Brot', { DEEPSEEK_API_KEY: 'x' }), (err) => err.status === 503 && !/abcd/.test(err.message));
});

test('Wöchentlicher Lauf löscht alte Caches, aber keine abfotografierten Tabellen', async () => {
  const { db } = base();
  const old = "datetime('now', '-40 days')";
  await db.run(`INSERT INTO searches (q, json, fetched_at) VALUES ('alt', '[]', ${old}), ('neu', '[]', datetime('now'))`);
  await db.run(`INSERT INTO foods (barcode, json, fetched_at) VALUES ('1', '{"source":"off"}', ${old}), ('2', '{"source":"label"}', ${old}), ('3', '{"source":"off"}', datetime('now'))`);
  await weeklyJob(db, null);
  assert.deepEqual((await db.all('SELECT q FROM searches')).map((r) => r.q), ['neu']);
  assert.deepEqual((await db.all('SELECT barcode FROM foods ORDER BY barcode')).map((r) => r.barcode), ['2', '3']);
});

test('KI-Menge ändern: Löschen und Neutippen verfälscht die Nährwerte nicht', () => {
  let it = { name: 'Brötchen', amount_g: 60, kcal: 150, protein: 6, carbs: 26, fat: 2 };
  for (const v of ['6', '', '1', '12', '120']) it = rescale(it, v);
  assert.deepEqual([it.amount_g, it.kcal, it.protein, it.carbs, it.fat], ['120', 300, 12, 52, 4]);
  for (const v of ['', '0', '.']) assert.equal(rescale(it, v).kcal, 0);
});

const reply = (content, finish_reason = 'stop') => Response.json({ choices: [{ message: { content }, finish_reason }] });

test('KI: abgeschnittene Antwort und Überlastung werden einmal wiederholt, Denkmodus ist aus', async (t) => {
  t.mock.method(console, 'error', () => {});
  const good = () => reply('{"items":[{"name":"Brot","amount_g":50,"kcal":110}]}');
  for (const bad of [() => reply('{"items":[{"na', 'length'), () => reply('null'), () => new Response('', { status: 429 })]) {
    const queue = [bad, good];
    const f = t.mock.method(globalThis, 'fetch', async () => queue.shift()());
    assert.equal((await parseMealText('Brot', { DEEPSEEK_API_KEY: 'x' })).items[0].kcal, 110);
    assert.equal(f.mock.callCount(), 2);
    assert.deepEqual(JSON.parse(f.mock.calls[0].arguments[1].body).thinking, { type: 'disabled' });
    f.mock.restore();
  }
  // leeres Guthaben: Wiederholen hilft nicht
  const f = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 402 }));
  await assert.rejects(parseMealText('Brot', { DEEPSEEK_API_KEY: 'x' }), /Guthaben/);
  assert.equal(f.mock.callCount(), 1);
});

test('Markenprodukt: richtige Sorte finden, sonst Schätzung behalten', () => {
  const p = (brand, name, kcal_100) => ({ brand, name, kcal_100, protein_100: 10, carbs_100: 4, fat_100: 0.2, barcode: name });
  const products = [p('Coca-Cola', 'Coca-Cola Zero Sugar', 0), p('Coca-Cola', 'Coca-Cola Vanilla', 43), p('Coca-Cola', 'Coca-Cola', 42), p('Pepsi', 'Cola', 42)];
  const cola = { name: 'Cola', brand: 'Coca-Cola', amount_g: 500, kcal: 200 };
  const hit = matchProduct(cola, products);
  assert.deepEqual([hit.name, hit.kcal, hit.protein, hit.source], ['Coca-Cola', 210, 50, 'off']);
  assert.equal(matchProduct({ ...cola, name: 'Cola Zero', kcal: 2 }, products).name, 'Coca-Cola Zero Sugar');
  for (const item of [{ ...cola, brand: 'Afri' }, { ...cola, brand: null }, { ...cola, amount_g: null }, { ...cola, name: 'Schokolade Nuss Riegel' }]) {
    assert.equal(matchProduct(item, products), item);
  }
});

test('KI-Endpunkt schlägt Marken nach und übersteht einen Ausfall der Datenbank', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { db } = base();
  const asked = [];
  const app = createApp({
    db,
    env: {},
    fetchProducts: async (q) => {
      asked.push(q);
      if (q.includes('kaputt')) throw new Error('OFF 503');
      if (q === 'ehrmann skyr') return [];
      return [{ name: 'Skyr Natur', brand: 'Ehrmann', kcal_100: 62, protein_100: 11, carbs_100: 4, fat_100: 0.2, barcode: '1' }];
    },
    parseMeal: async () => ({
      items: [
        { name: 'Skyr', brand: 'Ehrmann', amount_g: 200, kcal: 130 },
        { name: 'Riegel', brand: 'Kaputt', amount_g: 50, kcal: 200 },
        { name: 'Apfel', brand: null, amount_g: 150, kcal: 80 },
      ],
      meal: null,
    }),
  });
  const req = client(app);
  await req('/api/auth/register', { method: 'POST', body: { username: 'lukas', password: 'geheim123' } });
  const r = await (await req('/api/ai/parse', { method: 'POST', body: { text: 'egal' } })).json();
  assert.deepEqual(r.items.map((i) => i.kcal), [124, 200, 80]);
  assert.deepEqual(asked, ['ehrmann skyr', 'kaputt riegel', 'ehrmann']);
});

test('Gewicht aus dem Profil steht im Verlauf und überlebt ältere Nachträge', async () => {
  const { req } = setup();
  await req('/api/profile', { method: 'PUT', body: { weightKg: 75, date: '2026-12-20' } });
  await req('/api/weights', { method: 'POST', body: { date: '2026-11-01', kg: 85 } });
  assert.equal((await (await req('/api/profile')).json()).profile.weightKg, 75);
  assert.deepEqual(await (await req('/api/weights')).json(), [{ date: '2026-11-01', kg: 85 }, { date: '2026-12-20', kg: 75 }]);
  // Ohne Gewicht im Formular bleibt der Verlauf unberührt
  await req('/api/profile', { method: 'PUT', body: { age: 40, date: '2026-12-21' } });
  assert.equal((await (await req('/api/weights')).json()).length, 2);
});

test('Unmögliches Datum ist ein Eingabefehler', async () => {
  const { req } = setup();
  for (const d of ['2026-13-45', '2026-02-31', 'heute']) assert.equal((await req(`/api/day/${d}`)).status, 400);
  assert.equal((await req('/api/day/2028-02-29')).status, 200);
});

test('Zahlenfelder: Komma und Punkt gelten, Buchstaben und Minus nicht', () => {
  assert.equal(numText('78,5'), '78.5');
  assert.equal(numText('-1,2,3 kg'), '1.23');
  assert.equal(numText('1.850', true), '1850');
  for (const [raw, want] of [['1.200', '1200'], ['1,200', '1200'], ['1.5', '1.5'], ['12,25', '12.25'], ['0,125', '0.125']]) assert.equal(thousandsText(raw), want);
});

test('Doppeltipp führt dieselbe Aktion nur einmal aus', async () => {
  let n = 0;
  await Promise.all([once('a', async () => n++), once('a', async () => n++), once('b', async () => n++)]);
  await once('a', async () => n++); // kurz danach zählt noch als Doppeltipp
  assert.equal(n, 2);
});

test('Einträge haben Obergrenzen, auch beim Ändern', async () => {
  const { req } = setup();
  const add = (body) => req('/api/entries', { method: 'POST', body: { date: '2026-12-10', meal: 'lunch', name: 'x', kcal: 1, ...body } });
  assert.deepEqual([await (await add({ kcal: 99999999 })).json(), (await add({ amount_g: 10001 })).status, (await add({ fat: 2001 })).status], [{ error: 'Kalorien: höchstens 10.000 kcal' }, 400, 400]);
  const ok = await add({ kcal: 10000, amount_g: 10000 });
  assert.equal(ok.status, 201);
  assert.equal((await req(`/api/entries/${(await ok.json()).id}`, { method: 'PATCH', body: { kcal: 10001 } })).status, 400);
});

test('Bestehende Freundschaft gilt beim erneuten Hinzufügen nicht als neue Anfrage', async () => {
  const { app, req } = setup();
  await req('/api/admin/users', { method: 'POST', body: { username: 'anna', password: 'annaanna1' } });
  const anna = client(app);
  await anna('/api/auth/login', { method: 'POST', body: { username: 'anna', password: 'annaanna1' } });
  const add = async (r, username) => (await (await r('/api/friends', { method: 'POST', body: { username } })).json()).accepted;
  assert.equal(await add(req, 'anna'), false);
  assert.equal(await add(anna, 'lukas'), true);
  assert.equal(await add(req, 'anna'), true);
});

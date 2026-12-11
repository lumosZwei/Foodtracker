import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { computeTargets } from '../src/nutrition.js';
import { normalizeProduct } from '../src/off.js';
import { sanitizeItems } from '../src/ai.js';

function setup(env = {}) {
  const db = openDb(':memory:');
  const app = createApp({
    db,
    env,
    fetchProducts: async (q) => [{ name: `Treffer ${q}`, kcal_100: 100 }],
    fetchProduct: async (_db, code) => (code === '4000000000000' ? { name: 'Testprodukt', kcal_100: 250 } : null),
    parseMeal: async (text) => ({ items: [{ name: text, kcal: 100, protein: 1, carbs: 2, fat: 3 }], meal: null }),
  });
  const req = (path, opts = {}) =>
    app.request(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  return { db, app, req };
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
});

test('Barcode und Suche', async () => {
  const { req } = setup();
  assert.equal((await req('/api/foods/barcode/4000000000000')).status, 200);
  assert.equal((await req('/api/foods/barcode/4000000000001')).status, 404);
  assert.equal((await req('/api/foods/barcode/abc')).status, 400);
  const res = await (await req('/api/foods/search?q=milch')).json();
  assert.equal(res[0].name, 'Treffer milch');
});

test('Passwortschutz', async () => {
  const { req } = setup({ APP_PASSWORD: 'geheim' });
  assert.equal((await req('/api/profile')).status, 401);
  assert.equal((await req('/api/login', { method: 'POST', body: { password: 'falsch' } })).status, 401);
  const login = await req('/api/login', { method: 'POST', body: { password: 'geheim' } });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await req('/api/profile', { headers: { Cookie: cookie } })).status, 200);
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

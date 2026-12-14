// Open Food Facts: freie Lebensmitteldatenbank (https://world.openfoodfacts.org)
import { r1 } from './nutrition.js';

const BASE = globalThis.process?.env?.OFF_BASE_URL || 'https://world.openfoodfacts.org';
const UA = 'Bissen/0.1 (calorie tracker)';
const FIELDS = 'code,product_name,product_name_de,brands,nutriments,serving_quantity,serving_size,quantity';

/** Normalisiert ein OFF-Produkt auf unser Format (Werte pro 100 g). */
export function normalizeProduct(p) {
  if (!p) return null;
  const n = p.nutriments || {};
  let kcal = n['energy-kcal_100g'];
  if (kcal == null && n['energy_100g'] != null) kcal = n['energy_100g'] / 4.184; // kJ -> kcal
  if (kcal == null) return null;
  const name = (p.product_name_de || p.product_name || '').trim();
  if (!name) return null;
  return {
    barcode: p.code || null,
    name,
    brand: (p.brands || '').split(',')[0].trim() || null,
    kcal_100: Math.round(kcal),
    protein_100: r1(n.proteins_100g),
    carbs_100: r1(n.carbohydrates_100g),
    fat_100: r1(n.fat_100g),
    serving_g: Number(p.serving_quantity) || null,
    serving_label: p.serving_size || null,
    source: 'off',
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Holt JSON von Open Food Facts, versucht es bei Netz- oder Serverfehlern einmal erneut. 404 ergibt null. */
async function offFetch(path, timeoutMs = 8000, retry = true) {
  let res;
  try {
    res = await fetch(BASE + path, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (retry) return wait(600).then(() => offFetch(path, timeoutMs, false));
    throw err;
  }
  if (res.status === 404) return null; // unbekanntes Produkt: OFF antwortet mit 404
  if (!res.ok) {
    if (retry && res.status >= 500) return wait(600).then(() => offFetch(path, timeoutMs, false));
    throw new Error(`Open Food Facts antwortet mit ${res.status}`);
  }
  return res.json();
}

export async function searchProducts(query, { lang = 'de', pageSize = 25 } = {}) {
  const params = new URLSearchParams({
    search_terms: query,
    search_simple: '1',
    action: 'process',
    json: '1',
    page_size: String(pageSize),
    lc: lang,
    fields: FIELDS,
  });
  const data = await offFetch(`/cgi/search.pl?${params}`);
  return (data?.products || []).map(normalizeProduct).filter(Boolean);
}

export async function getProduct(db, barcode) {
  // Selbst abfotografierte Nährwerttabellen (source 'label') laufen nicht ab
  const cached = await db.get(
    "SELECT json FROM foods WHERE barcode = ? AND (fetched_at > datetime('now', '-30 days') OR json_extract(json, '$.source') = 'label')",
    barcode
  );
  if (cached) return JSON.parse(cached.json);

  const data = await offFetch(`/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${FIELDS}`);
  const product = data?.status === 1 ? normalizeProduct({ code: barcode, ...data.product }) : null;
  if (product) await saveProduct(db, product);
  return product;
}

export async function saveProduct(db, product) {
  await db.run(
    "INSERT INTO foods (barcode, json) VALUES (?, ?) ON CONFLICT(barcode) DO UPDATE SET json = excluded.json, fetched_at = datetime('now')",
    product.barcode,
    JSON.stringify(product)
  );
}

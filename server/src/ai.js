// DeepSeek-Anbindung: freie Texteingabe -> strukturierte Lebensmittel mit Nährwerten.
// Die API ist OpenAI-kompatibel (POST /chat/completions).
import { r1 } from './nutrition.js';

const SYSTEM_PROMPT = `Du bist ein Ernährungsassistent in einer Kalorien-Tracking-App.
Der Nutzer beschreibt, was er gegessen oder getrunken hat, meist auf Deutsch und oft ungenau.
Zerlege die Beschreibung in einzelne Lebensmittel und schätze für jedes realistische Mengen und Nährwerte.

Regeln:
- Nutze übliche Portionsgrößen in Deutschland, wenn keine Menge genannt ist (z. B. Brötchen 60 g, Scheibe Brot 50 g, EL Öl 10 g, Tasse Kaffee 200 ml).
- Markenprodukte: verwende typische Werte dieser Marke, falls bekannt.
- brand: die Marke, wenn der Nutzer sie nennt, sie auf dem Foto lesbar ist oder das Produkt selbst eine Marke ist (z. B. Snickers), sonst null. name ist dann die genaue Sorte, z. B. "Skyr Vanille" oder "Cola Zero".
- amount_g ist die verzehrte Menge in Gramm (bei Getränken ml ≈ g).
- kcal, protein, carbs, fat sind die Werte für die GESAMTE verzehrte Menge, nicht pro 100 g.
- confidence: "high", "medium" oder "low", je nachdem wie sicher die Schätzung ist.
- meal: "breakfast", "lunch", "dinner" oder "snack", nur wenn es aus dem Text eindeutig hervorgeht, sonst null.
- Antworte ausschließlich mit JSON in genau diesem Format:
{"items":[{"name":"Vollkornbrötchen","brand":null,"amount_g":60,"kcal":150,"protein":6,"carbs":26,"fat":2,"confidence":"medium"}],"meal":null,"note":"optionaler kurzer Hinweis"}`;

export class AiError extends Error {
  constructor(message, status = 502, retry = false) {
    super(message);
    this.status = status;
    this.retry = retry;
  }
}

export function sanitizeItems(raw) {
  const items = Array.isArray(raw?.items) ? raw.items : [];
  return items
    .filter((i) => i && typeof i.name === 'string' && i.name.trim())
    .slice(0, 20)
    .map((i) => ({
      name: i.name.trim().slice(0, 120),
      brand: typeof i.brand === 'string' && i.brand.trim() ? i.brand.trim().slice(0, 60) : null,
      amount_g: i.amount_g != null ? Math.max(0, r1(i.amount_g)) : null,
      kcal: Math.max(0, Math.round(Number(i.kcal) || 0)),
      protein: Math.max(0, r1(i.protein)),
      carbs: Math.max(0, r1(i.carbs)),
      fat: Math.max(0, r1(i.fat)),
      confidence: ['high', 'medium', 'low'].includes(i.confidence) ? i.confidence : 'medium',
    }));
}

const PHOTO_HINT = `Der Nutzer schickt ein Foto seiner Mahlzeit, eventuell mit kurzer Beschreibung.
Erkenne die Lebensmittel auf dem Bild und schätze die Mengen anhand von Tellergröße, Besteck und Verpackungen.
Ist auf dem Bild kein Essen zu sehen, antworte mit leerer items-Liste und erkläre es in note.`;

/** Bild als data:-URL (jpeg/png/webp/gif, base64). Gibt die URL zurück oder wirft. */
export function checkImage(image) {
  if (image?.length > 8_000_000) throw new AiError('Das Bild ist zu groß.', 413);
  if (typeof image !== 'string' || !/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(image)) {
    throw new AiError('Ungültiges Bild', 400);
  }
  return image;
}

/** Wie askOnce, versucht es bei vorübergehenden Fehlern (Netz, Zeitlimit, 429, 5xx, kaputtes JSON) einmal erneut. */
async function askDeepSeek(...args) {
  try {
    return await askOnce(...args);
  } catch (err) {
    if (!err.retry) throw err;
    await new Promise((r) => setTimeout(r, 800));
    return askOnce(...args);
  }
}

/** Schickt eine Anfrage an DeepSeek und gibt die JSON-Antwort zurück. image: data:-URL oder null */
async function askOnce(env, system, userContent, image) {
  const apiKey = env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new AiError('Kein DEEPSEEK_API_KEY in der .env hinterlegt.', 503);
  const base = (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
  const model = image ? env.DEEPSEEK_VISION_MODEL || 'deepseek-flash' : env.DEEPSEEK_MODEL || 'deepseek-flash';

  let res;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        thinking: { type: 'disabled' }, // sonst an: verbraucht max_tokens und ignoriert temperature
        temperature: 0.2,
        max_tokens: 3000, // 1200 schnitt lange Mahlzeiten ab; bezahlt wird nur, was wirklich kommt
        // shortcut: json_object ist für Bildanfragen nicht dokumentiert, daher dort weggelassen und Codeblöcke unten abgestreift
        ...(image ? {} : { response_format: { type: 'json_object' } }),
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: userContent },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    });
  } catch (err) {
    console.error('DeepSeek nicht erreichbar:', err.message);
    throw new AiError(err.name === 'TimeoutError' ? 'Die KI braucht gerade zu lange. Versuch es gleich noch mal.' : 'Die KI ist gerade nicht erreichbar. Versuch es gleich noch mal.', 502, true);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error(`DeepSeek-Fehler ${res.status} (${model}):`, detail.slice(0, 500));
    // Details nur ins Log: die Antwort kann Teile des API-Keys enthalten
    const msg = { 401: 'Der DeepSeek-Key ist ungültig.', 402: 'Das DeepSeek-Guthaben ist aufgebraucht.', 429: 'Die KI ist gerade überlastet. Versuch es gleich noch mal.' }[res.status];
    throw new AiError(msg || `Die KI meldet einen Fehler (${res.status}). Versuch es gleich noch mal.`, res.status === 401 ? 503 : 502, res.status === 429 || res.status >= 500);
  }
  let content = '';
  let finish = null;
  try {
    const data = await res.json(); // wirft auch, wenn die Verbindung mitten in der Antwort abreißt
    finish = data.choices?.[0]?.finish_reason;
    content = (data.choices?.[0]?.message?.content || '').replace(/^\s*```(?:json)?|```\s*$/g, '');
    const parsed = JSON.parse(content);
    if (!parsed || typeof parsed !== 'object') throw new Error('kein JSON-Objekt');
    return { parsed, usage: data.usage ?? null };
  } catch (err) {
    console.error(`DeepSeek ohne gültiges JSON (${finish}, ${err.message}):`, content.slice(0, 300));
    throw new AiError('Die KI-Antwort war unvollständig. Versuch es noch mal oder beschreib weniger auf einmal.', 502, true);
  }
}

/** text: Beschreibung (bei Foto optional), image: data:-URL oder null */
export async function parseMealText(text, env = globalThis.process?.env ?? {}, image = null) {
  const userContent = image
    ? [
        { type: 'text', text: text.trim() ? `Beschreibung: ${text.slice(0, 500)}` : 'Was ist auf dem Foto?' },
        { type: 'image_url', image_url: { url: image } },
      ]
    : text.slice(0, 1000);
  const { parsed, usage } = await askDeepSeek(env, image ? `${SYSTEM_PROMPT}\n\n${PHOTO_HINT}` : SYSTEM_PROMPT, userContent, image);
  const meal = ['breakfast', 'lunch', 'dinner', 'snack'].includes(parsed.meal) ? parsed.meal : null;
  return {
    items: sanitizeItems(parsed),
    meal,
    note: typeof parsed.note === 'string' ? parsed.note.slice(0, 300) : null,
    usage,
  };
}

const LABEL_PROMPT = `Du liest Nährwerttabellen von Lebensmittelverpackungen ab.
Lies die Werte pro 100 g (bzw. 100 ml) genau so ab, wie sie auf dem Foto stehen. Nicht schätzen.
Steht nur kJ da, rechne in kcal um (kJ / 4,184). Ist eine Portionsgröße angegeben, gib sie in Gramm an.
Ist der Produktname oder die Marke auf dem Foto zu sehen, gib sie an, sonst null.
Ist keine Nährwerttabelle lesbar, setze kcal_100 auf null.
Antworte ausschließlich mit JSON in genau diesem Format:
{"name":"Proteinpudding Schoko","brand":"Milbona","kcal_100":75,"protein_100":10,"carbs_100":5.5,"fat_100":1.5,"serving_g":200}`;

/** Prüft die von der KI gelesene Tabelle. Gibt ein Produkt (Werte pro 100 g) zurück oder null. */
export function sanitizeLabel(raw, barcode, name) {
  const num = (v, max) => {
    const n = v == null || v === '' ? NaN : Number(v); // Number(null) wäre 0
    return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
  };
  const kcal = num(raw?.kcal_100, 900);
  if (kcal == null) return null;
  const text = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : null);
  return {
    barcode,
    name: text(name) || text(raw.name) || `Produkt ${barcode}`,
    brand: text(raw.brand),
    kcal_100: Math.round(kcal),
    protein_100: r1(num(raw.protein_100, 100) ?? 0),
    carbs_100: r1(num(raw.carbs_100, 100) ?? 0),
    fat_100: r1(num(raw.fat_100, 100) ?? 0),
    serving_g: num(raw.serving_g, 5000) || null,
    serving_label: null,
    source: 'label',
  };
}

/** Foto einer Nährwerttabelle -> Produkt pro 100 g, oder null wenn nichts lesbar ist */
export async function parseLabel(image, barcode, name = '', env = globalThis.process?.env ?? {}) {
  const userContent = [
    { type: 'text', text: name.trim() ? `Produktname laut Nutzer: ${name.slice(0, 120)}` : 'Lies die Nährwerttabelle ab.' },
    { type: 'image_url', image_url: { url: image } },
  ];
  const { parsed } = await askDeepSeek(env, LABEL_PROMPT, userContent, image);
  return sanitizeLabel(parsed, barcode, name);
}

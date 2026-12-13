// DeepSeek-Anbindung: freie Texteingabe -> strukturierte Lebensmittel mit Nährwerten.
// Die API ist OpenAI-kompatibel (POST /chat/completions).
import { r1 } from './nutrition.js';

const SYSTEM_PROMPT = `Du bist ein Ernährungsassistent in einer Kalorien-Tracking-App.
Der Nutzer beschreibt, was er gegessen oder getrunken hat, meist auf Deutsch und oft ungenau.
Zerlege die Beschreibung in einzelne Lebensmittel und schätze für jedes realistische Mengen und Nährwerte.

Regeln:
- Nutze übliche Portionsgrößen in Deutschland, wenn keine Menge genannt ist (z. B. Brötchen 60 g, Scheibe Brot 50 g, EL Öl 10 g, Tasse Kaffee 200 ml).
- Markenprodukte: verwende typische Werte dieser Marke, falls bekannt.
- amount_g ist die verzehrte Menge in Gramm (bei Getränken ml ≈ g).
- kcal, protein, carbs, fat sind die Werte für die GESAMTE verzehrte Menge, nicht pro 100 g.
- confidence: "high", "medium" oder "low", je nachdem wie sicher die Schätzung ist.
- meal: "breakfast", "lunch", "dinner" oder "snack", nur wenn es aus dem Text eindeutig hervorgeht, sonst null.
- Antworte ausschließlich mit JSON in genau diesem Format:
{"items":[{"name":"Vollkornbrötchen","amount_g":60,"kcal":150,"protein":6,"carbs":26,"fat":2,"confidence":"medium"}],"meal":null,"note":"optionaler kurzer Hinweis"}`;

export class AiError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

export function sanitizeItems(raw) {
  const items = Array.isArray(raw?.items) ? raw.items : [];
  return items
    .filter((i) => i && typeof i.name === 'string' && i.name.trim())
    .slice(0, 20)
    .map((i) => ({
      name: i.name.trim().slice(0, 120),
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
  if (typeof image !== 'string' || !/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(image)) {
    throw new AiError('Ungültiges Bild', 400);
  }
  if (image.length > 8_000_000) throw new AiError('Das Bild ist zu groß.', 413);
  return image;
}

/** text: Beschreibung (bei Foto optional), image: data:-URL oder null */
export async function parseMealText(text, env = globalThis.process?.env ?? {}, image = null) {
  const apiKey = env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new AiError('Kein DEEPSEEK_API_KEY in der .env hinterlegt.', 503);
  const base = (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
  const model = image ? env.DEEPSEEK_VISION_MODEL || 'deepseek-flash' : env.DEEPSEEK_MODEL || 'deepseek-chat';
  const userContent = image
    ? [
        { type: 'text', text: text.trim() ? `Beschreibung: ${text.slice(0, 500)}` : 'Was ist auf dem Foto?' },
        { type: 'image_url', image_url: { url: image } },
      ]
    : text.slice(0, 1000);

  let res;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 1200,
        // shortcut: json_object ist für Bildanfragen nicht dokumentiert, daher dort weggelassen und Codeblöcke unten abgestreift
        ...(image ? {} : { response_format: { type: 'json_object' } }),
        messages: [
          { role: 'system', content: image ? `${SYSTEM_PROMPT}\n\n${PHOTO_HINT}` : SYSTEM_PROMPT },
          { role: 'user', content: userContent },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });
  } catch (err) {
    throw new AiError(`DeepSeek nicht erreichbar: ${err.message}`);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new AiError(`DeepSeek-Fehler ${res.status}: ${detail.slice(0, 200)}`, res.status === 401 ? 503 : 502);
  }
  const data = await res.json();
  const content = (data.choices?.[0]?.message?.content || '').replace(/^\s*```(?:json)?|```\s*$/g, '');
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new AiError('DeepSeek hat kein gültiges JSON geliefert.');
  }
  const meal = ['breakfast', 'lunch', 'dinner', 'snack'].includes(parsed.meal) ? parsed.meal : null;
  return {
    items: sanitizeItems(parsed),
    meal,
    note: typeof parsed.note === 'string' ? parsed.note.slice(0, 300) : null,
    usage: data.usage ?? null,
  };
}
